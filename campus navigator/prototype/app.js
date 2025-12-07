// Simple prototype app.js — Map + POIs + floor toggle

mapboxgl.accessToken = typeof MAPBOX_ACCESS_TOKEN !== 'undefined' ? MAPBOX_ACCESS_TOKEN : '';

const DEFAULT_CENTER = [78.431956, 17.54324]; // [lng, lat]

const map = new mapboxgl.Map({
  container: 'map',
  style: mapboxgl.accessToken ? 'mapbox://styles/mapbox/streets-v12' : 'https://demotiles.maplibre.org/style.json',
  center: DEFAULT_CENTER,
  zoom: 16
});

map.addControl(new mapboxgl.NavigationControl());
const geolocate = new mapboxgl.GeolocateControl({positionOptions: {enableHighAccuracy: true}, trackUserLocation: true});
map.addControl(geolocate);

let poisData = null;
let markers = [];
let currentRoute = null;
let currentFloor = null;
let userLocation = null; // [lng, lat]

// keep track of currently selected POI for voice-floor commands
let currentSelectedPOI = null;

// Try to get a high-accuracy position via the control
geolocate.on('geolocate', (e)=>{
  userLocation = [e.coords.longitude, e.coords.latitude];
});

// Also attempt standard geolocation on load
if(navigator.geolocation){
  navigator.geolocation.getCurrentPosition((pos)=>{ userLocation = [pos.coords.longitude, pos.coords.latitude]; }, ()=>{} , {enableHighAccuracy:true, maximumAge:60000});
}

fetch('pois.json').then(r=>r.json()).then(data=>{
  poisData = data;
  // load saved POIs from localStorage if present
  const saved = localStorage.getItem('mru_pois');
  if(saved){
    try{ const j = JSON.parse(saved); if(j.pois) poisData.pois = j.pois; }catch(e){ console.warn('invalid saved pois', e); }
  }
  populatePOIList(poisData.pois);
  addPOIMarkers(poisData.pois);
  verifyCoordinates();
});

function populatePOIList(pois){
  const list = document.getElementById('poi-list');
  list.innerHTML = '';
  pois.forEach(p=>{
    const el = document.createElement('div');
    el.className = 'poi-item';
    el.innerHTML = `<div class="title">${p.name}</div><div class="meta">${p.category||''}</div>`;
    el.onclick = ()=>{ flyToPOI(p); showPOIDetails(p); };
    list.appendChild(el);
  });
}

function addPOIMarkers(pois){
  // clear
  markers.forEach(m=>m.remove()); markers = [];
  pois.forEach(p=>{
    const el = document.createElement('div'); el.className='marker';
    el.style.width='20px'; el.style.height='20px'; el.style.borderRadius='10px'; el.style.background='#7A0F1A';
    el.style.border='2px solid white'; el.style.boxShadow='0 2px 6px rgba(0,0,0,0.12)';
    const marker = new mapboxgl.Marker(el).setLngLat([p.lng,p.lat]).addTo(map);
    el.addEventListener('click', ()=>{ flyToPOI(p); showPOIDetails(p); });
    markers.push(marker);
  });
}

function flyToPOI(p){
  map.flyTo({center:[p.lng,p.lat], zoom:18});
}

function showPOIDetails(p){
  currentSelectedPOI = p;
  // If building has floors show floor controls
  const fc = document.getElementById('floor-controls');
  const floorsDiv = document.getElementById('floors');
  if(p.building_id && poisData.buildings && poisData.buildings[p.building_id]){
    const b = poisData.buildings[p.building_id];
    fc.classList.remove('hidden');
    floorsDiv.innerHTML = '';
    const keys = Object.keys(b.floors);
    keys.forEach(f=>{
      const btn = document.createElement('button'); btn.className='floor-btn'; btn.textContent=f;
      btn.onclick = ()=>{ setFloor(p.building_id, f); }
      floorsDiv.appendChild(btn);
    });
  } else {
    fc.classList.add('hidden');
    removeFloorLayers();
  }
  // draw route from user's current location (if available) or map center to POI
  const origin = userLocation ? userLocation : [map.getCenter().lng, map.getCenter().lat];
  drawRoute(origin, [p.lng,p.lat]);
}

function setFloor(buildingId, floor){
  currentFloor = floor;
  // Update UI
  document.querySelectorAll('.floor-btn').forEach(b=>{ b.classList.toggle('active', b.textContent===floor); });
  // remove previous layers
  removeFloorLayers();
  const building = poisData.buildings[buildingId];
  if(!building) return;
  const floorData = building.floors[floor];
  if(!floorData) return;

  // add source/layer for each feature
  floorData.features.forEach((feat,idx)=>{
    const id = `floor-${buildingId}-${floor}-${idx}`;
    if(map.getSource(id)) map.removeSource(id);
    if(map.getLayer(id)) map.removeLayer(id);
    map.addSource(id, {type:'geojson', data: feat});
    map.addLayer({id:id, type:'fill', source:id, paint:{'fill-color':'#FFD700','fill-opacity':0.35}});
  });
}

function removeFloorLayers(){
  if(!poisData || !poisData.buildings) return;
  Object.keys(poisData.buildings).forEach(bid=>{
    const b = poisData.buildings[bid];
    Object.keys(b.floors).forEach(f=>{
      (b.floors[f].features||[]).forEach((feat,idx)=>{
        const id = `floor-${bid}-${f}-${idx}`;
        if(map.getLayer(id)) map.removeLayer(id);
        if(map.getSource(id)) map.removeSource(id);
      });
    });
  });
}

async function drawRoute(fromLngLat, toLngLat){
  // remove existing
  if(currentRoute){ if(map.getLayer('route')) map.removeLayer('route'); if(map.getSource('route')) map.removeSource('route'); }

  // If Mapbox token available, request Directions API for accurate route & ETA
  if(mapboxgl.accessToken){
    try{
      const url = `https://api.mapbox.com/directions/v5/mapbox/walking/${fromLngLat[0]},${fromLngLat[1]};${toLngLat[0]},${toLngLat[1]}?geometries=geojson&overview=full&access_token=${mapboxgl.accessToken}`;
      const res = await fetch(url);
      const json = await res.json();
      if(json && json.routes && json.routes[0]){
        const routeGeo = json.routes[0].geometry;
        const routeFeature = { type:'Feature', geometry: routeGeo };
        map.addSource('route', { type:'geojson', data: routeFeature });
        map.addLayer({ id:'route', type:'line', source:'route', layout:{'line-cap':'round','line-join':'round'}, paint:{'line-color':'#0074D9','line-width':5}});
        currentRoute = routeFeature;
        // populate steps and speak ETA
        const duration = Math.round(json.routes[0].duration/60); // minutes
        // Mapbox steps are in routes[0].legs[0].steps
        populateSteps(json.routes[0].legs[0].steps || []);
        speak(`Route calculated. Estimated time ${duration} minute${duration>1?'s':''}. Say start guidance to begin turn by turn.`);
        return;
      }
    }catch(e){ console.warn('Directions error', e); }
  }

  // If no Mapbox token or Mapbox Directions failed, try OSRM public router for routing/steps
  try{
    const osrmUrl = `https://router.project-osrm.org/route/v1/foot/${fromLngLat[0]},${fromLngLat[1]};${toLngLat[0]},${toLngLat[1]}?overview=full&geometries=geojson&steps=true`;
    const r = await fetch(osrmUrl);
    const j = await r.json();
    if(j && j.routes && j.routes[0]){
      const routeGeo = j.routes[0].geometry;
      const routeFeature = { type:'Feature', geometry: routeGeo };
      map.addSource('route', { type:'geojson', data: routeFeature });
      map.addLayer({ id:'route', type:'line', source:'route', layout:{'line-cap':'round','line-join':'round'}, paint:{'line-color':'#0074D9','line-width':5}});
      currentRoute = routeFeature;

      // OSRM steps are in routes[0].legs[0].steps
      const osrmSteps = (j.routes[0].legs && j.routes[0].legs[0] && j.routes[0].legs[0].steps) ? j.routes[0].legs[0].steps : [];
      // normalize steps to include maneuver.instruction and geometry
      const norm = osrmSteps.map(s=>{
        const instr = (s.maneuver && s.maneuver.instruction) ? s.maneuver.instruction : ((s.maneuver && s.maneuver.type) ? `${s.maneuver.type} ${s.name||''}` : (s.name||'Proceed'));
        return { maneuver: { instruction: instr, location: s.maneuver && s.maneuver.location ? s.maneuver.location : (s.geometry && s.geometry.coordinates && s.geometry.coordinates[0] ? s.geometry.coordinates[0] : null) }, distance: s.distance, duration: s.duration, geometry: s.geometry };
      });
      populateSteps(norm);
      // speak ETA from OSRM route duration
      const durationMin = Math.round((j.routes[0].duration||0)/60);
      speak(`Route calculated. Estimated time ${durationMin} minute${durationMin>1?'s':''}. Say start guidance to begin turn by turn.`);
      return;
    }
  }catch(e){ console.warn('OSRM routing error', e); }

  // fallback: straight line if everything fails
  const route = { type:'Feature', geometry: { type:'LineString', coordinates: [fromLngLat, toLngLat] } };
  map.addSource('route', { type:'geojson', data: route });
  map.addLayer({ id:'route', type:'line', source:'route', layout:{'line-cap':'round','line-join':'round'}, paint:{'line-color':'#0074D9','line-width':4}});
  currentRoute = route;
}

// Steps UI and guidance with live auto-advance using geolocation
let guidanceTimer = null;
let guidanceIndex = 0;
let guidanceWatchId = null;
let currentTarget = null; // [lng, lat]
function populateSteps(steps){
  const stepsList = document.getElementById('steps-list');
  const routeStepsDiv = document.getElementById('route-steps');
  routeStepsDiv.classList.remove('hidden');
  stepsList.innerHTML = '';
  steps.forEach((s,idx)=>{
    const el = document.createElement('div'); el.className='step-item';
    const instr = s.maneuver && s.maneuver.instruction ? s.maneuver.instruction : (s.name||'');
    el.innerHTML = `<strong>Step ${idx+1}</strong><div>${instr}</div><div class="meta">${Math.round(s.distance||0)} m</div>`;
    stepsList.appendChild(el);
  });
  // store for guidance
  window.__mru_steps = steps;

  // create or update highlight source/layer for current step
  if(map){
    if(!map.getSource('current-step')){
      map.addSource('current-step', { type:'geojson', data: { type:'FeatureCollection', features: [] } });
      map.addLayer({ id:'current-step', type:'line', source:'current-step', layout:{'line-cap':'round','line-join':'round'}, paint:{'line-color':'#D4A017','line-width':6}});
    }
    // clear any previous highlight
    const empty = { type:'FeatureCollection', features: [] };
    try{ map.getSource('current-step') && map.getSource('current-step').setData(empty); }catch(e){}
  }
}

function startGuidance(){
  const steps = window.__mru_steps || [];
  if(steps.length===0){ speak('No route steps available.'); return; }
  guidanceIndex = 0;
  speak('Starting guidance');
  // start geolocation watch for auto-advance (if available)
  if(navigator.geolocation){
    guidanceWatchId = navigator.geolocation.watchPosition(onPositionUpdate, (e)=>{}, {enableHighAccuracy:true, maximumAge:1000});
  }
  runNextStep();
}

function stopGuidance(){
  if(guidanceTimer) clearTimeout(guidanceTimer);
  guidanceTimer = null;
  if(guidanceWatchId){ navigator.geolocation.clearWatch(guidanceWatchId); guidanceWatchId = null; }
  currentTarget = null;
  speak('Guidance stopped');
}

function runNextStep(){
  const steps = window.__mru_steps || [];
  if(guidanceIndex >= steps.length){ speak('You have arrived at your destination'); return; }
  const s = steps[guidanceIndex];
  const instr = s.maneuver && s.maneuver.instruction ? s.maneuver.instruction : (s.name||'Proceed');
  speak(instr);
  // set current target (maneuver location) for auto-advance
  if(s.maneuver && s.maneuver.location){ currentTarget = s.maneuver.location; } else { currentTarget = null; }
  // estimate wait time before next step (fallback)
  const wait = Math.max(2000, Math.min(15000, Math.round((s.duration||5)*1000)));
  guidanceIndex++;
  if(guidanceTimer) clearTimeout(guidanceTimer);
  guidanceTimer = setTimeout(()=>{ runNextStep(); }, wait);
  // highlight this step on the map if we have geometry
  try{
    if(s.geometry){
      const feat = (s.geometry.type === 'LineString') ? { type:'Feature', geometry: s.geometry } : { type:'Feature', geometry: { type:'LineString', coordinates: s.geometry.coordinates } };
      const fc = { type:'FeatureCollection', features: [feat] };
      if(map.getSource('current-step')) map.getSource('current-step').setData(fc);
      // optionally pan to this step's geometry centroid
      try{
        const coords = feat.geometry.coordinates;
        const mid = coords[Math.floor(coords.length/2)];
        map.easeTo({ center: mid, duration: 700 });
      }catch(e){}
    }
  }catch(e){ console.warn('Highlight step error', e); }
}

function onPositionUpdate(pos){
  if(!currentTarget) return;
  const lat = pos.coords.latitude; const lng = pos.coords.longitude;
  const dist = haversineDistance(lat, lng, currentTarget[1], currentTarget[0]);
  // read threshold from localStorage or UI
  const saved = parseFloat(localStorage.getItem('mru_threshold') || document.getElementById('auto-advance-threshold').value || 8);
  const threshold = isNaN(saved) ? 8 : saved;
  // if within threshold meters, auto-advance
  if(dist <= threshold){
    if(guidanceTimer) clearTimeout(guidanceTimer);
    // run next step immediately
    runNextStep();
  }
}

document.getElementById('start-guidance').addEventListener('click', ()=>{ startGuidance(); });
document.getElementById('stop-guidance').addEventListener('click', ()=>{ stopGuidance(); });

// Simple search
const searchEl = document.getElementById('search');
searchEl.addEventListener('input', ()=>{
  const q = searchEl.value.trim().toLowerCase();
  if(!poisData) return;
  const filtered = poisData.pois.filter(p => p.name.toLowerCase().includes(q) || (p.category||'').toLowerCase().includes(q));
  populatePOIList(filtered);
  addPOIMarkers(filtered);
});

// Voice command (Web Speech API)
const voiceBtn = document.getElementById('voice-btn');
const voiceStatus = document.getElementById('voice-status');
let recognizing = false;
let recognition = null;
if('webkitSpeechRecognition' in window || 'SpeechRecognition' in window){
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  recognition = new SR();
  recognition.lang = 'en-US';
  recognition.interimResults = false;
  recognition.maxAlternatives = 1;

  recognition.onstart = ()=>{ recognizing = true; voiceBtn.classList.add('recording'); voiceStatus.textContent='Listening...'; };
  recognition.onend = ()=>{ recognizing = false; voiceBtn.classList.remove('recording'); voiceStatus.textContent='Tap the mic and say: "Navigate to Library"'; };
  recognition.onresult = (e)=>{ const text = e.results[0][0].transcript; handleVoiceCommand(text); };
  recognition.onerror = (e)=>{ console.warn('Voice error', e); voiceStatus.textContent='Voice error: '+(e.error||''); };
}

voiceBtn.addEventListener('click', ()=>{
  if(!recognition){ voiceStatus.textContent='Voice not supported in this browser.'; return; }
  if(recognizing){ recognition.stop(); } else { recognition.start(); }
});

function handleVoiceCommand(text){
  voiceStatus.textContent = `Heard: "${text}"`;
  const q = text.toLowerCase();
  // simple parsing
  if(q.startsWith('navigate to ') || q.startsWith('go to ') || q.startsWith('take me to ')){
    const phrase = q.replace(/^navigate to |^go to |^take me to /,'').trim();
    performSearchAndNavigate(phrase);
    return;
  }
  if(q.startsWith('search for ') || q.startsWith('find ')){
    const phrase = q.replace(/^search for |^find /,'').trim();
    performSearchOnly(phrase);
    return;
  }
  // floor change commands
  if(q.includes('floor') && currentSelectedPOI){
    const m = q.match(/floor\s*(\d+)/);
    if(m){ setFloor(currentSelectedPOI.building_id, m[1]); speak(`Showing floor ${m[1]}`); }
    return;
  }
  voiceStatus.textContent = `Command not recognized: "${text}"`;
}

function performSearchOnly(phrase){
  const found = poisData.pois.filter(p => p.name.toLowerCase().includes(phrase) || (p.category||'').toLowerCase().includes(phrase));
  if(found.length===0){ speak('No matching place found'); voiceStatus.textContent='No matching place found'; return; }
  populatePOIList(found); addPOIMarkers(found); speak(`Found ${found.length} result${found.length>1?'s':''}`);
}

function performSearchAndNavigate(phrase){
  const found = poisData.pois.find(p => p.name.toLowerCase().includes(phrase) || (p.category||'').toLowerCase().includes(phrase));
  if(!found){ speak('No matching place found'); voiceStatus.textContent='No matching place found'; return; }
  flyToPOI(found); showPOIDetails(found); speak(`Navigating to ${found.name}`);
}

function speak(text){
  if('speechSynthesis' in window){ const u = new SpeechSynthesisUtterance(text); window.speechSynthesis.cancel(); window.speechSynthesis.speak(u); }
}

// Wait for map style to load to safely add sources
map.on('load', ()=>{
  // placeholder for future sources
});

if(!mapboxgl.accessToken){
  console.warn('Mapbox access token not set. Replace MAPBOX_ACCESS_TOKEN in index.html to enable Directions & styles.');
}

// Coordinate verification against campus centroid
const CAMPUS_CENTER = { lat: 17.54324, lng: 78.431956 };
function haversineDistance(lat1,lon1,lat2,lon2){
  function toRad(x){ return x*Math.PI/180; }
  const R = 6371000; // m
  const dLat = toRad(lat2-lat1); const dLon = toRad(lon2-lon1);
  const a = Math.sin(dLat/2)*Math.sin(dLat/2) + Math.cos(toRad(lat1))*Math.cos(toRad(lat2))*Math.sin(dLon/2)*Math.sin(dLon/2);
  const c = 2*Math.atan2(Math.sqrt(a), Math.sqrt(1-a));
  return R*c;
}

function verifyCoordinates(){
  if(!poisData) return;
  const out = document.getElementById('coord-check');
  let msgs = [];
  poisData.pois.forEach(p=>{
    const d = haversineDistance(CAMPUS_CENTER.lat, CAMPUS_CENTER.lng, p.lat, p.lng);
    p._distance_from_campus_m = Math.round(d);
    if(d>500) msgs.push(`${p.name}: ${Math.round(d)} m (outside expected campus area)`);
  });
  if(msgs.length===0) out.textContent = 'All POIs are within ~500m of campus center.';
  else out.innerHTML = 'Some POIs are far: <br/>' + msgs.join('<br/>');
  }

  // Theme functions will be added below this section

  // Theme toggle & persistence
  const themeToggleBtn = document.getElementById('theme-toggle');
  function applyTheme(theme){
    document.body.setAttribute('data-theme', theme);
    localStorage.setItem('mru_theme', theme);
    if(themeToggleBtn) themeToggleBtn.textContent = theme === 'dark' ? '☀️' : '🌙';
    // small rotation animation to emphasize change
    if(themeToggleBtn){ themeToggleBtn.classList.add('anim'); setTimeout(()=>{ themeToggleBtn.classList.remove('anim'); }, 600); }

    // Optionally change map style; prefer Mapbox styles if token present, otherwise use MapLibre raster styles (no token required)
    if(map){
      // define MapLibre raster style objects (light and dark) for non-Mapbox usage
      const lightStyle = {
        version: 8,
        sources: {
          rasterTiles: {
            type: 'raster',
            tiles: ['https://a.tile.openstreetmap.org/{z}/{x}/{y}.png','https://b.tile.openstreetmap.org/{z}/{x}/{y}.png','https://c.tile.openstreetmap.org/{z}/{x}/{y}.png'],
            tileSize: 256
          }
        },
        layers: [{ id: 'raster-tiles', type: 'raster', source: 'rasterTiles' }]
      };
      const darkStyle = {
        version: 8,
        sources: {
          rasterTiles: {
            type: 'raster',
            tiles: ['https://a.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}.png','https://b.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}.png','https://c.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}.png'],
            tileSize: 256
          }
        },
        layers: [{ id: 'raster-tiles', type: 'raster', source: 'rasterTiles' }]
      };

      // Crossfade: fade out map canvas, set style, then fade back in
      const canvas = map.getCanvas();
      canvas.style.transition = 'opacity 420ms ease';
      canvas.style.opacity = '0';
      setTimeout(()=>{
        // Save current route/floor/selection
        const savedRoute = currentRoute;
        const savedFloor = currentFloor;
        const savedSelected = currentSelectedPOI;
        // choose style depending on token availability
        if(mapboxgl && mapboxgl.accessToken){
          const styleUrl = theme === 'dark' ? 'mapbox://styles/mapbox/dark-v11' : 'mapbox://styles/mapbox/streets-v12';
          map.setStyle(styleUrl);
          map.once('styledata', ()=>{
            // reapply route and floor after style load
            try{ if(savedRoute){ if(map.getSource('route')) map.removeSource('route'); if(map.getLayer('route')) map.removeLayer('route'); map.addSource('route',{type:'geojson', data: savedRoute}); map.addLayer({ id:'route', type:'line', source:'route', layout:{'line-cap':'round','line-join':'round'}, paint:{'line-color':'#0074D9','line-width':5}}); } }catch(e){}
            if(savedFloor && savedSelected && savedSelected.building_id){ setTimeout(()=>{ setFloor(savedSelected.building_id, savedFloor); }, 300); }
            canvas.style.opacity = '1';
          });
        } else {
          // use MapLibre raster styles
          const chosen = theme === 'dark' ? darkStyle : lightStyle;
          try{ map.setStyle(chosen); }catch(e){ console.warn('setStyle with object failed, trying setStyle with JSON', e); map.setStyle(JSON.parse(JSON.stringify(chosen))); }
          map.once('styledata', ()=>{
            try{ if(savedRoute){ if(map.getSource('route')) map.removeSource('route'); if(map.getLayer('route')) map.removeLayer('route'); map.addSource('route',{type:'geojson', data: savedRoute}); map.addLayer({ id:'route', type:'line', source:'route', layout:{'line-cap':'round','line-join':'round'}, paint:{'line-color':'#0074D9','line-width':5}}); } }catch(e){}
            if(savedFloor && savedSelected && savedSelected.building_id){ setTimeout(()=>{ setFloor(savedSelected.building_id, savedFloor); }, 300); }
            canvas.style.opacity = '1';
          });
        }
      }, 180);
    }
  }

  // After applying theme, run accessibility contrast check and auto-fix if necessary
  function getColorVar(name){ return getComputedStyle(document.documentElement).getPropertyValue(name).trim(); }
  function luminance(r,g,b){ const a=[r,g,b].map((v)=>{ v=v/255; return v<=0.03928? v/12.92: Math.pow((v+0.055)/1.055,2.4); }); return 0.2126*a[0]+0.7152*a[1]+0.0722*a[2]; }
  function contrastRatio(hex1, hex2){ function hexToRgb(h){ h=h.replace('#',''); if(h.length===3) h=h.split('').map(c=>c+c).join(''); return [parseInt(h.substr(0,2),16), parseInt(h.substr(2,2),16), parseInt(h.substr(4,2),16)]; }
    const c1=hexToRgb(hex1); const c2=hexToRgb(hex2); const L1=luminance(c1[0],c1[1],c1[2]); const L2=luminance(c2[0],c2[1],c2[2]); const lighter=Math.max(L1,L2); const darker=Math.min(L1,L2); return (lighter+0.05)/(darker+0.05);
  }

  function runAccessibilityAdjustments(){
    // Ensure --accent vs --card-bg and --text vs --card-bg meet contrast ~4.5
    const root = document.documentElement;
    const accent = getColorVar('--accent') || '#7A0F1A';
    const card = getColorVar('--card-bg') || '#ffffff';
    const text = getColorVar('--text') || (document.body.getAttribute('data-theme')==='dark' ? '#ffffff' : '#111');
    const cr = contrastRatio(accent, card);
    if(cr < 4.5){
      // darken/lighten accent slightly depending on theme
      if(document.body.getAttribute('data-theme')==='dark') root.style.setProperty('--accent','#FFD27A'); else root.style.setProperty('--accent','#7A0F1A');
    }
    const cr2 = contrastRatio(text, card);
    if(cr2 < 4.5){
      if(document.body.getAttribute('data-theme')==='dark') root.style.setProperty('--text','#ffffff'); else root.style.setProperty('--text','#0b0b0b');
    }
  }

  // call accessibility adjustments after theme apply
  setTimeout(()=>{ runAccessibilityAdjustments(); }, 300);

  // init theme from localStorage or system preference
  const savedTheme = localStorage.getItem('mru_theme');
  if(savedTheme){ applyTheme(savedTheme); }
  else {
    const prefersDark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
    applyTheme(prefersDark ? 'dark' : 'light');
  }

  if(themeToggleBtn){ themeToggleBtn.addEventListener('click', ()=>{ const next = document.body.getAttribute('data-theme') === 'dark' ? 'light' : 'dark'; applyTheme(next); }); }

// Admin editor logic: save/export POIs
document.getElementById('toggle-admin').addEventListener('click', ()=>{
  const ap = document.getElementById('admin-panel'); ap.classList.toggle('hidden');
});
document.getElementById('poi-form').addEventListener('submit', (e)=>{
  e.preventDefault();
  const name = document.getElementById('poi-name').value.trim();
  const category = document.getElementById('poi-category').value.trim();
  const lat = parseFloat(document.getElementById('poi-lat').value);
  const lng = parseFloat(document.getElementById('poi-lng').value);
  const bid = document.getElementById('poi-bid').value.trim();
  if(!name || !lat || !lng) return alert('Name, lat and lng required');
  const id = name.toLowerCase().replace(/[^a-z0-9]+/g,'') + Date.now();
  const obj = { id:id, name:name, category:category, lat:lat, lng:lng, building_id: bid||undefined };
  poisData.pois.push(obj);
  localStorage.setItem('mru_pois', JSON.stringify({pois: poisData.pois}));
  populatePOIList(poisData.pois); addPOIMarkers(poisData.pois); verifyCoordinates();
  speak('POI saved');
  document.getElementById('poi-form').reset();
});

document.getElementById('export-pois').addEventListener('click', ()=>{
  const blob = new Blob([JSON.stringify({pois: poisData.pois}, null, 2)], {type:'application/json'});
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a'); a.href = url; a.download = 'mru_pois.json'; a.click(); URL.revokeObjectURL(url);
});

document.getElementById('clear-pois').addEventListener('click', ()=>{
  if(!confirm('Clear locally stored POIs? This will not remove the prototype sample file.')) return;
  localStorage.removeItem('mru_pois');
  // reload original data
  fetch('pois.json').then(r=>r.json()).then(data=>{ poisData = data; populatePOIList(poisData.pois); addPOIMarkers(poisData.pois); verifyCoordinates(); });
});

// Auto-advance threshold control
const thresholdEl = document.getElementById('auto-advance-threshold');
if(thresholdEl){
  const saved = localStorage.getItem('mru_threshold');
  if(saved) thresholdEl.value = saved;
  thresholdEl.addEventListener('change', ()=>{
    const v = parseFloat(thresholdEl.value);
    if(isNaN(v) || v<1) return; localStorage.setItem('mru_threshold', v);
  });
}
