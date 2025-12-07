Campus Navigator (Prototype)

This small Flask app displays campus buildings on an interactive map and provides a simple route/directions flow (opens Google Maps for turn-by-turn).

Quick start (Windows PowerShell):

```powershell
python -m venv .venv; .\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
python app.py
```

Then open http://127.0.0.1:5000/ in your browser.

Notes:
- The app serves `GET /api/buildings` which returns building locations from `buildings.json`.
- The map uses Leaflet (loaded from CDN) and draws a straight-line route between origin and destination, and also opens Google Maps directions in a new tab for turn-by-turn navigation.
- If you deploy over HTTPS and allow geolocation, you can use "Current location" as the origin.

Original campus map
- Use the "Show Original Campus Map" button on the map to view the embedded Google MyMaps version of the campus (contains the map created earlier with blocks, grounds, cafeteria, etc.). This toggles the original iframe view.
- To import the original map data into `buildings.json`, export the MyMaps as KML, convert to GeoJSON (many online tools or `ogr2ogr`), then transform points into the simple `[{"id":...,"name":...,"lat":...,"lng":...,"description":...}]` format and replace `buildings.json`.

Next steps you might want:
- Integrate a routing engine (OSRM / GraphHopper) for real path routing inside the campus.
- Add search indexing and faster suggestion UX.
