// MRU app.js - fetches /api/buildings, shows markers, routing via OSRM, voice guidance

let map, userMarker, routeLayer, watchId = null, currentRoute = null, stepIdx = 0;
const osrmBase = "https://router.project-osrm.org";

async function init(){
  // center map on the embed center you provided
  map = L.map('map').setView([17.56273701645386, 78.44121699458634], 17);

  L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19, attribution: '&copy; OpenStreetMap contributors'
  }).addTo(map);

  await populatePlaces();
  attachUI();
}

async function populatePlaces(){
  try {
    const res = await fetch('/api/buildings');
    const data = await res.json();
    window.places = data;

    const start = document.getElementById('startSelect');
    const end = document.getElementById('endSelect');
    start.innerHTML = '<option value="">Select starting point</option>';
    end.innerHTML = '<option value="">Select destination</option>';

    data.forEach(p => {
      const opt1 = document.createElement('option');
      opt1.value = JSON.stringify({lat:p.lat,lng:p.lng,name:p.name});
      opt1.textContent = p.name;
      start.appendChild(opt1);

      const opt2 = opt1.cloneNode(true);
      end.appendChild(opt2);

      const marker = L.marker([p.lat,p.lng]).addTo(map);
      marker.bindPopup(`<b>${p.name}</b><br>${p.description || ''}<br><button onclick="selectAndNavigate(${p.lat},${p.lng},'${escape(p.name)}')">Navigate</button>`);
    });
  } catch(err){
    console.error("Could not load places", err);
    alert("Failed to load building list.");
  }
}

function attachUI(){
  document.getElementById('useMyLocation').addEventListener('click', () => getMyLocation(true));
  document.getElementById('swapBtn').addEventListener('click', swapPoints);
  document.getElementById('getDirBtn').addEventListener('click', onGetDirections);
  document.getElementById('cancelBtn').addEventListener('click', cancelNavigation);
}

function getMyLocation(center=false){
  if(!navigator.geolocation){ alert('Geolocation not supported'); return; }
  navigator.geolocation.getCurrentPosition(pos => {
    const lat = pos.coords.latitude, lng = pos.coords.longitude;
    if(!userMarker) userMarker = L.marker([lat,lng], {title:'You'}).addTo(map);
    else userMarker.setLatLng([lat,lng]);
    if(center) map.setView([lat,lng], 18);
  }, err => { alert('Unable to get location: ' + err.message); }, { enableHighAccuracy:true });
}

function swapPoints(){
  const s = document.getElementById('startSelect');
  const e = document.getElementById('endSelect');
  const tmp = s.value;
  s.value = e.value;
  e.value = tmp;
}

function parseOptionValue(val){
  if(!val) return null;
  try { return JSON.parse(val); } catch(e) { return null; }
}

function selectAndNavigate(lat, lng, nameEscaped){
  const str = JSON.stringify({lat:lat,lng:lng,name:unescape(nameEscaped)});
  const end = document.getElementById('endSelect');
  for(let i=0;i<end.options.length;i++){
    if(end.options[i].value === str || end.options[i].text === unescape(nameEscaped)){
      end.selectedIndex = i;
      break;
    }
  }
  onGetDirections();
}

async function onGetDirections(){
  const startVal = document.getElementById('startSelect').value;
  const endVal = document.getElementById('endSelect').value;

  let startCoords = null;
  if(startVal){
    const p = parseOptionValue(startVal);
    startCoords = {lat:p.lat, lng:p.lng};
  } else if(userMarker){
    const ll = userMarker.getLatLng(); startCoords = {lat:ll.lat, lng:ll.lng};
  } else {
    try {
      const pos = await new Promise((resolve, reject) =>
        navigator.geolocation.getCurrentPosition(resolve, reject, {enableHighAccuracy:true})
      );
      startCoords = {lat:pos.coords.latitude, lng:pos.coords.longitude};
      if(!userMarker) userMarker = L.marker([startCoords.lat, startCoords.lng]).addTo(map);
      else userMarker.setLatLng([startCoords.lat, startCoords.lng]);
    } catch(err){
      alert('Please select a start point or allow location access.');
      return;
    }
  }

  if(!endVal){ alert('Please choose a destination.'); return; }
  const endParsed = parseOptionValue(endVal);
  const endCoords = {lat:endParsed.lat, lng:endParsed.lng};

  const url = `${osrmBase}/route/v1/foot/${startCoords.lng},${startCoords.lat};${endCoords.lng},${endCoords.lat}?overview=full&geometries=geojson&steps=true`;
  try {
    const r = await fetch(url);
    const j = await r.json();
    if(!j.routes || j.routes.length===0){ alert('No route found'); return; }
    currentRoute = j.routes[0];
    drawRoute(currentRoute);
    stepIdx = 0;
    document.getElementById('cancelBtn').style.display = 'block';
    startWatchingPosition();
    speak(`Navigation started to ${endParsed.name}`);
    showInstructionsPanel(`Navigating to ${endParsed.name}`);
  } catch(err){
    console.error(err);
    alert('Routing failed.');
  }
}

function drawRoute(route){
  if(routeLayer) map.removeLayer(routeLayer);
  const coords = route.geometry.coordinates.map(c => [c[1], c[0]]);
  routeLayer = L.polyline(coords, {color:'#4b57ff', weight:6, opacity:0.9}).addTo(map);
  map.fitBounds(routeLayer.getBounds(), {padding:[60,60]});
}

function startWatchingPosition(){
  if(watchId) navigator.geolocation.clearWatch(watchId);
  watchId = navigator.geolocation.watchPosition(pos => {
    const lat = pos.coords.latitude, lng = pos.coords.longitude;
    if(!userMarker) userMarker = L.marker([lat,lng], {title:'You'}).addTo(map);
    else userMarker.setLatLng([lat,lng]);

    if(currentRoute) checkManeuvers([lat,lng]);
  }, err => { console.warn('watch error', err); }, { enableHighAccuracy:true, maximumAge:1000, timeout:5000 });
}

function checkManeuvers(userLatLng){
  const steps = [];
  currentRoute.legs.forEach(leg => leg.steps.forEach(s => steps.push(s)));
  if(stepIdx >= steps.length){
    speak('You have arrived at your destination.');
    showInstructionsPanel('You have arrived.');
    cancelNavigation();
    return;
  }

  const nextStep = steps[stepIdx];
  const m = nextStep.maneuver;
  const stepLat = m.location[1], stepLng = m.location[0];
  const dist = haversine(userLatLng[0], userLatLng[1], stepLat, stepLng);
  if(dist < 15) {
    let inst = nextStep.maneuver.instruction || nextStep.name || nextStep.maneuver.type || 'Proceed';
    inst = stripHtml(inst);
    speak(inst);
    showInstructionsPanel(inst);
    stepIdx++;
  } else {
    showInstructionsPanel(`Next: ${stripHtml(nextStep.maneuver.instruction||nextStep.name||'Proceed')} — ${Math.round(dist)} m`);
  }
}

function cancelNavigation(){
  if(routeLayer) { map.removeLayer(routeLayer); routeLayer = null; }
  currentRoute = null;
  if(watchId) { navigator.geolocation.clearWatch(watchId); watchId = null; }
  document.getElementById('cancelBtn').style.display = 'none';
  showInstructionsPanel('Navigation cancelled.');
  speak('Navigation cancelled');
}

function stripHtml(html){ const tmp = document.createElement('div'); tmp.innerHTML = html || ''; return tmp.textContent || tmp.innerText || ''; }

function showInstructionsPanel(text){ const el = document.getElementById('instructions'); el.hidden = false; el.textContent = text; setTimeout(()=> { if(currentRoute==null) el.hidden = true; }, 10000); }

function speak(text){ if(!('speechSynthesis' in window)) return; const u = new SpeechSynthesisUtterance(text); u.rate = 1; window.speechSynthesis.cancel(); window.speechSynthesis.speak(u); }

function haversine(lat1, lon1, lat2, lon2){ function toRad(v){ return v * Math.PI / 180; } const R = 6371000; const dLat = toRad(lat2 - lat1); const dLon = toRad(lon2 - lon1); const a = Math.sin(dLat/2)*Math.sin(dLat/2) + Math.cos(toRad(lat1))*Math.cos(toRad(lat2))*Math.sin(dLon/2)*Math.sin(dLon/2); const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1-a)); return R * c; }

window.addEventListener('load', init);
