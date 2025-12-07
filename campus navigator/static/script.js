// Simple site-wide client JS for navigation/search interactions
document.addEventListener('DOMContentLoaded', ()=>{
  const navigateBtn = document.getElementById('navigateBtn');
  if(navigateBtn){
    navigateBtn.addEventListener('click', ()=>{
      const from = document.getElementById('from') ? document.getElementById('from').value : '';
      const to = document.getElementById('to') ? document.getElementById('to').value : '';
      const mode = document.getElementById('mode') ? document.getElementById('mode').value : 'walking';
      if(!to){ alert('Please select a destination.'); return; }
      // build redirect to /directions route in the Flask app
      const params = new URLSearchParams();
      if(from) params.set('origin', from);
      params.set('destination', to);
      params.set('mode', mode);
      window.location = '/directions?' + params.toString();
    });
  }

  // simple client-side search suggestions (if LOCATIONS available)
  const search = document.getElementById('search');
  const suggestions = document.getElementById('suggestions');
  if(search){
    // prefer POI_INDEX if available (loaded earlier), otherwise use LOCATIONS
    search.addEventListener('input', ()=>{
      const q = search.value.trim().toLowerCase();
      if(!suggestions) return;
      suggestions.innerHTML = '';
      if(!q) { suggestions.style.display='none'; return; }
      const pool = (typeof POI_INDEX !== 'undefined' && POI_INDEX.length) ? POI_INDEX.map(p=>p.name) : (typeof LOCATIONS !== 'undefined' ? LOCATIONS : []);
      const results = pool.filter(s=>s.toLowerCase().includes(q)).slice(0,8);
      results.forEach(r=>{
        const d = document.createElement('div'); d.textContent = r; d.tabIndex = 0; d.className='suggestion-item';
        d.addEventListener('click', ()=>{
          // attempt to navigate to building page if POI exists
          const found = (typeof POI_INDEX !== 'undefined') ? POI_INDEX.find(p=>p.name===r) : null;
          if(found) window.location = '/building/' + found.id; else window.location = 'https://www.google.com/maps/search/' + encodeURIComponent(r);
        });
        suggestions.appendChild(d);
      });
      suggestions.style.display = results.length? 'block' : 'none';
    });
  }
  
  // Welcome speech on home page
  if(document.body.classList.contains('home') || window.location.pathname === '/' ){ 
    try{ if('speechSynthesis' in window){ const msg = new SpeechSynthesisUtterance('Welcome to Mallareddy University Campus Navigator. Say find cafeteria or click Open Map to begin.'); speechSynthesis.cancel(); speechSynthesis.speak(msg);} }catch(e){}
  }

  // Voice search: fetch POIs and perform navigation to building pages
  let POI_INDEX = [];
  fetch('/static/pois.json').then(r=>r.json()).then(d=>{ POI_INDEX = d.pois || []; }).catch(()=>{});

  const voiceBtn = document.getElementById('voice-btn');
  if(voiceBtn && ( 'webkitSpeechRecognition' in window || 'SpeechRecognition' in window)){
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    const recog = new SR(); recog.lang='en-US'; recog.interimResults=false; recog.maxAlternatives=1;
    recog.onresult = (e)=>{
      const t = e.results[0][0].transcript || '';
      const q = t.toLowerCase();
      // try direct match against POI names
      const found = POI_INDEX.find(p=> p.name.toLowerCase().includes(q) || (p.category||'').toLowerCase().includes(q));
      if(found){ window.location = '/building/' + found.id; return; }
      // if not found, redirect to map with search
      window.location = '/map?search=' + encodeURIComponent(q);
    };
    voiceBtn.addEventListener('click', ()=>{ try{ recog.start(); }catch(e){ console.warn(e); } });
  } else if(voiceBtn){
    voiceBtn.style.display='none';
  }

  // Lightbox for building gallery images
  function openLightbox(images, startIndex=0){
    let idx = startIndex;
    const modal = document.createElement('div'); modal.id='mru-lightbox'; modal.innerHTML = `
      <div class="lb-backdrop"></div>
      <div class="lb-content"><button class="lb-close">×</button><img src="" alt="" /><div class="lb-controls"><button class="lb-prev">◀</button><button class="lb-next">▶</button></div></div>`;
    document.body.appendChild(modal);
    const imgEl = modal.querySelector('img'); const prev = modal.querySelector('.lb-prev'); const next = modal.querySelector('.lb-next'); const close = modal.querySelector('.lb-close');
    const setImg = ()=>{ imgEl.src = '/static/images/' + images[idx]; };
    setImg();
    prev.addEventListener('click', ()=>{ idx = (idx-1+images.length)%images.length; setImg(); });
    next.addEventListener('click', ()=>{ idx = (idx+1)%images.length; setImg(); });
    close.addEventListener('click', ()=>{ modal.remove(); });
    modal.querySelector('.lb-backdrop').addEventListener('click', ()=> modal.remove());
  }

  // attach gallery click handlers on building pages
  document.querySelectorAll('.gallery img').forEach((el,i)=>{
    el.style.cursor='pointer';
    el.addEventListener('click', ()=>{
      // gather all images from gallery
      const imgs = Array.from(el.closest('.gallery').querySelectorAll('img')).map(im=> im.getAttribute('src').split('/').pop());
      openLightbox(imgs, i);
    });
  });

  // PWA install prompt handling
  let deferredPrompt = null;
  window.addEventListener('beforeinstallprompt', (e)=>{
    e.preventDefault(); deferredPrompt = e;
    const btn = document.createElement('button'); btn.id='install-btn'; btn.className='btn'; btn.textContent='Install App';
    btn.style.marginLeft='8px'; document.querySelector('.header-row').appendChild(btn);
    btn.addEventListener('click', async ()=>{
      if(!deferredPrompt) return; deferredPrompt.prompt(); const choice = await deferredPrompt.userChoice; if(choice.outcome==='accepted'){ alert('Thanks — installer accepted'); } deferredPrompt = null; btn.remove();
    });
  });
});

const searchInput = document.getElementById("search");
const suggestionsBox = document.getElementById("suggestions");
const navigateBtn = document.getElementById("navigateBtn");

searchInput.addEventListener("input", () => {
  const query = searchInput.value.toLowerCase();
  suggestionsBox.innerHTML = "";
  if (query) {
    const filtered = LOCATIONS.filter((loc) => loc.toLowerCase().includes(query));
    filtered.forEach((loc) => {
      const div = document.createElement("div");
      div.textContent = loc;
      div.onclick = () => {
        searchInput.value = loc;
        suggestionsBox.style.display = "none";
      };
      suggestionsBox.appendChild(div);
    });
    suggestionsBox.style.display = filtered.length ? "block" : "none";
  } else {
    suggestionsBox.style.display = "none";
  }
});
navigateBtn.addEventListener("click", () => {
  const fromVal = document.getElementById("from").value;
  const toVal = document.getElementById("to").value;
  const mode = document.getElementById("mode").value || "walking";

  if (!toVal) {
    alert("Please select a destination.");
    return;
  }

  if (!fromVal || fromVal === "__CURRENT__") {
    useCurrentLocation(toVal, mode);
  } else {
    openServerDirections(fromVal, toVal, mode);
  }
});

function useCurrentLocation(destinationName, mode) {
  const isSecure = location.protocol === "https:" || location.hostname === "localhost";
  if (!isSecure || !navigator.geolocation) {
   
    openServerDirections("", destinationName, mode);
    return;
  }

  navigator.geolocation.getCurrentPosition(
    (pos) => {
      const lat = pos.coords.latitude.toFixed(6);
      const lng = pos.coords.longitude.toFixed(6);
      const originParam = `${lat},${lng}`;
      const url = `/directions?origin=${encodeURIComponent(originParam)}&destination=${encodeURIComponent(destinationName)}&mode=${encodeURIComponent(mode)}`;
      window.location.href = url;
    },
    () => {
      openServerDirections("", destinationName, mode);
    },
    { enableHighAccuracy: true, timeout: 8000 }
  );
}

function openServerDirections(originName, destinationName, mode) {
  const url = `/directions?origin=${encodeURIComponent(originName)}&destination=${encodeURIComponent(destinationName)}&mode=${encodeURIComponent(mode)}`;
  window.location.href = url;
}
