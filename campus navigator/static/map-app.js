// Lightweight mobile-focused map app using MapLibre and OSRM fallback
(function(){
  const DEFAULT_CENTER = [78.431956, 17.54324]; // [lng, lat]
  const map = new maplibregl.Map({
    container: 'map',
    style: 'https://demotiles.maplibre.org/style.json',
    center: DEFAULT_CENTER,
    zoom: 16
  });

  map.addControl(new maplibregl.NavigationControl());
  // add locate-me geolocate control
  map.addControl(new maplibregl.GeolocateControl({positionOptions:{enableHighAccuracy:true},trackUserLocation:true,showAccuracyCircle:true}));

  let pois = [];
  let events = [];
  let emergency = {};
  let routeLayerId = 'mru-route';
  let guidanceIndex = 0;
  let guidanceWatchId = null;
  let guidanceTimer = null;
  let currentTarget = null; // [lng, lat]

  function loadPois(){
    fetch('/static/pois.json').then(r=>r.json()).then(j=>{
      pois = j.pois || [];
      events = j.events || [];
      emergency = j.emergency || {};
      showEmergency(emergency);
      addPoiMarkers(pois);
      addEventMarkers(events);
      // if URL has target param, auto-navigate
      const params = new URLSearchParams(window.location.search);
      const target = params.get('target');
      const autostart = params.get('autostart');
      const search = params.get('search');
      if(search){
        const q = search.toLowerCase();
        const found = pois.find(p=> p.name.toLowerCase().includes(q) || (p.category||'').toLowerCase().includes(q));
        if(found){ map.flyTo({center:[found.lng,found.lat], zoom:18}); }
      }
      if(target){
        const poi = pois.find(p=> p.id === target);
        if(poi){
          // store current target for UI actions
          window.__mru_current_target_poi = poi;
          if(autostart=='1'){
            // open Google Maps directions to the poi (user requested external navigation)
            const gurl = `https://www.google.com/maps/dir/?api=1&destination=${poi.lat},${poi.lng}&travelmode=walking`;
            window.open(gurl, '_blank');
          } else {
            // highlight the POI and fly to it
            map.flyTo({center:[poi.lng, poi.lat], zoom:18});
          }
        }
      }
    }).catch(err=>{console.warn('POI load failed',err)});
  }

  function showEmergency(e){
    const cont = document.getElementById('em-contact');
    const call = document.getElementById('call-security');
    if(!cont || !call) return;
    cont.innerHTML = `<div>Security: ${e.security || 'N/A'}</div><div>Medical: ${e.medical || 'N/A'}</div>`;
    call.href = 'tel:' + (e.security || '');
  }

  const markerEls = [];
  function addPoiMarkers(list){
    list.forEach(p=>{
      const el = document.createElement('div'); el.className='poi-marker'; el.style.background='#7A0F1A'; el.style.width='18px'; el.style.height='18px'; el.style.borderRadius='50%'; el.style.boxShadow='0 2px 8px rgba(0,0,0,0.2)';
      const m = new maplibregl.Marker(el).setLngLat([p.lng,p.lat]).setPopup(new maplibregl.Popup({offset:12}).setHTML(`<strong>${p.name}</strong><div class='muted'>${p.category || ''}</div>`)).addTo(map);
      markerEls.push(m);
    });
  }

  function addEventMarkers(list){
    list.forEach(ev=>{
      const el = document.createElement('div'); el.className='event-marker'; el.style.background='#0066cc'; el.style.width='14px'; el.style.height='14px'; el.style.borderRadius='4px';
      new maplibregl.Marker(el).setLngLat([ev.lng,ev.lat]).setPopup(new maplibregl.Popup({offset:12}).setHTML(`<strong>${ev.title}</strong><div class='muted'>${ev.description}</div><div class='muted'>${(new Date(ev.time)).toLocaleString()}</div>`)).addTo(map);
    });
  }

  function clearRoute(){
    if(map.getLayer(routeLayerId)) map.removeLayer(routeLayerId);
    if(map.getSource(routeLayerId)) map.removeSource(routeLayerId);
  }

  // Draw route with OSRM, support alternatives and return the selected route's steps
  async function drawRoute(from,to, preferAccessible=false){
    clearRoute();
    const fromStr = `${from[0]},${from[1]}`;
    const toStr = `${to[0]},${to[1]}`;
    // request alternatives to choose accessible-friendly route heuristically
    const url = `https://router.project-osrm.org/route/v1/foot/${fromStr};${toStr}?overview=full&geometries=geojson&steps=true&alternatives=true`;
    try{
      const res = await fetch(url);
      const data = await res.json();
      if(data && data.routes && data.routes.length){
        // pick best route: if preferAccessible, choose route with fewest steps and fewest 'stairs' keywords
        let chosen = data.routes[0];
        if(preferAccessible && data.routes.length>1){
          const scoreRoute = (r)=>{
            const steps = (r.legs||[]).flatMap(l=>l.steps||[]);
            const stairsCount = steps.filter(s=> (s.maneuver && s.maneuver.instruction && s.maneuver.instruction.toLowerCase().includes('stairs')) || (s.name && s.name.toLowerCase().includes('stairs')) ).length;
            return stairsCount*10 + steps.length;
          }
          chosen = data.routes.reduce((best,r)=> scoreRoute(r) < scoreRoute(best) ? r : best, data.routes[0]);
        }
        const g = chosen.geometry;
        map.addSource(routeLayerId, { type:'geojson', data: { type:'Feature', geometry: g }});
        map.addLayer({ id: routeLayerId, type:'line', source: routeLayerId, paint: { 'line-color':'#0066cc','line-width':5,'line-opacity':0.95}});
        // populate steps and store for guidance
        const stepsCont = document.getElementById('route-steps');
        if(stepsCont){
          stepsCont.innerHTML = '';
          const legs = chosen.legs || [];
          const allSteps = [];
          legs.forEach(leg=>{
            (leg.steps||[]).forEach(s=>{
              allSteps.push(s);
              const d = document.createElement('div'); d.className='step-item'; d.innerHTML = `<strong>${s.maneuver && s.maneuver.instruction ? s.maneuver.instruction : (s.name||'Proceed')}</strong><div class='muted'>${Math.round(s.distance||0)} m</div>`;
              stepsCont.appendChild(d);
            });
          });
          // store globally for guidance auto-advance
          window.__mru_steps = allSteps;
        }
        // fit to route
        const coords = g.coordinates;
        const bounds = coords.reduce((b,c)=> b.extend(c), new maplibregl.LngLatBounds(coords[0],coords[0]));
        map.fitBounds(bounds, { padding: 40 });
        return true;
      }
    }catch(e){console.warn('Routing failed', e);} 
    // fallback straight line
    map.addSource(routeLayerId, { type:'geojson', data: { type:'Feature', geometry: { type:'LineString', coordinates: [from,to] }}});
    map.addLayer({ id: routeLayerId, type:'line', source: routeLayerId, paint: { 'line-color':'#ff7a00','line-width':4,'line-opacity':0.9}});
    return false;
  }

  // Guidance / auto-advance functions
  function startGuidance(){
    const steps = window.__mru_steps || [];
    if(steps.length===0){ alert('No route loaded to guide.'); return; }
    guidanceIndex = 0; // start at first
    // start geolocation watch
    if(navigator.geolocation){
      guidanceWatchId = navigator.geolocation.watchPosition(onPositionUpdate, (e)=>console.warn('geo err',e), { enableHighAccuracy:true, maximumAge:2000, timeout:10000 });
    }
    runNextStep();
  }

  function stopGuidance(){
    if(guidanceTimer) { clearTimeout(guidanceTimer); guidanceTimer = null; }
    if(guidanceWatchId){ navigator.geolocation.clearWatch(guidanceWatchId); guidanceWatchId = null; }
    currentTarget = null; guidanceIndex = 0; window.__mru_steps = window.__mru_steps || [];
    if('speechSynthesis' in window) speechSynthesis.speak(new SpeechSynthesisUtterance('Guidance stopped'));
  }

  function runNextStep(){
    const steps = window.__mru_steps || [];
    if(guidanceIndex >= steps.length){ if('speechSynthesis' in window) speechSynthesis.speak(new SpeechSynthesisUtterance('You have arrived.')); return; }
    const s = steps[guidanceIndex];
    const instr = s.maneuver && s.maneuver.instruction ? s.maneuver.instruction : (s.name||'Proceed');
    if('speechSynthesis' in window) speechSynthesis.speak(new SpeechSynthesisUtterance(instr));
    // set current target
    if(s.maneuver && s.maneuver.location){ currentTarget = [s.maneuver.location[0], s.maneuver.location[1]]; }
    // fallback target - estimate using step geometry or route end
    else if(s.geometry && s.geometry.coordinates && s.geometry.coordinates.length){ const c = s.geometry.coordinates[s.geometry.coordinates.length-1]; currentTarget = [c[0], c[1]]; }
    else currentTarget = null;
    // schedule fallback timer based on step distance/duration
    const wait = Math.max(3000, Math.min(20000, Math.round((s.duration||5)*1000)));
    guidanceIndex++;
    if(guidanceTimer) clearTimeout(guidanceTimer);
    guidanceTimer = setTimeout(()=> runNextStep(), wait);
  }

  function onPositionUpdate(pos){
    if(!currentTarget) return;
    const lat = pos.coords.latitude; const lng = pos.coords.longitude;
    // threshold meters read from localStorage or default
    const saved = parseFloat(localStorage.getItem('mru_threshold') || 8);
    const threshold = isNaN(saved) ? 8 : saved;
    const dist = haversineDistance(lat, lng, currentTarget[1], currentTarget[0]);
    if(dist <= threshold){
      // advance immediately
      if(guidanceTimer) { clearTimeout(guidanceTimer); guidanceTimer = null; }
      runNextStep();
    }
  }

  // helper haversine function
  function haversineDistance(lat1,lon1,lat2,lon2){ function toRad(x){return x*Math.PI/180;} const R=6371000; const dLat = toRad(lat2-lat1); const dLon = toRad(lon2-lon1); const a=Math.sin(dLat/2)*Math.sin(dLat/2)+Math.cos(toRad(lat1))*Math.cos(toRad(lat2))*Math.sin(dLon/2)*Math.sin(dLon/2); const c=2*Math.atan2(Math.sqrt(a),Math.sqrt(1-a)); return R*c; }

  // small utility to find POI by name
  function findPoiByName(q){
    q = q.toLowerCase();
    return pois.find(p => p.name.toLowerCase().includes(q) || (p.category||'').toLowerCase().includes(q));
  }

  // search handler
  const searchEl = document.getElementById('search');
  if(searchEl){
    searchEl.addEventListener('keydown', (ev)=>{ if(ev.key==='Enter'){ const v=searchEl.value.trim(); if(!v) return; const found=findPoiByName(v); if(found){ map.flyTo({center:[found.lng,found.lat],zoom:18}); drawRoute([map.getCenter().lng,map.getCenter().lat],[found.lng,found.lat]); } else alert('No matching place found.'); } });
  }

  // guidance controls
  document.getElementById('start-guidance').addEventListener('click', ()=>{
    // If a target POI is set (from building or search), open Google Maps directions; otherwise ask user to select a POI
    const poi = window.__mru_current_target_poi;
    if(poi){
      const gurl = `https://www.google.com/maps/dir/?api=1&destination=${poi.lat},${poi.lng}&travelmode=walking`;
      window.open(gurl, '_blank');
      if('speechSynthesis' in window) speechSynthesis.speak(new SpeechSynthesisUtterance('Opening directions in Google Maps'));
      return;
    }
    alert('Select a destination (tap a POI or use search) to start navigation.');
  });
  document.getElementById('stop-guidance').addEventListener('click', ()=>{ clearRoute(); const steps = document.getElementById('route-steps'); if(steps) steps.innerHTML=''; if('speechSynthesis' in window) speechSynthesis.speak(new SpeechSynthesisUtterance('Guidance stopped')); });

  // offline download button (caches key assets via service worker)
  document.getElementById('download-offline').addEventListener('click', async ()=>{
    if('serviceWorker' in navigator && navigator.serviceWorker.controller){
      navigator.serviceWorker.controller.postMessage({action:'downloadOffline'});
      alert('Offline download started — check your browser downloads or SW log.');
    } else alert('Service worker not active; load site over HTTPS or restart server.');
  });

  // register service worker
  if('serviceWorker' in navigator){
    navigator.serviceWorker.register('/static/sw.js').then(r=>console.log('SW registered',r)).catch(e=>console.warn('SW reg failed',e));
  }

  map.on('load', ()=>{ loadPois(); });

})();
