from flask import Flask, render_template, request, redirect, url_for
import json
import os

app = Flask(__name__)

CAMPUS_COORDS = {
    "Malla Reddy University": (17.5616, 78.4764),
    "Library": (17.5619, 78.4767),
    "Hostels": (17.5623, 78.4772),
    "Canteen": (17.5618, 78.4765),
    "Sports Complex": (17.5625, 78.4776),
    "MRUH GYM": (17.5620, 78.4769),
    "Admin Block": (17.5617, 78.4763),
    "Auditorium": (17.5615, 78.4768),
    "Labs": (17.5622, 78.4770)
}


LOCATION_LIST = [
    "Malla Reddy University",
    "Library",
    "Hostels",
    "Canteen",
    "Sports Complex",
    "MRUH GYM",
    "Admin Block",
    "Auditorium",
    "Labs"
]

@app.route("/")
def index():
    return render_template("index.html", locations=LOCATION_LIST)


@app.route("/map")
def map_view():
    return render_template("map.html", locations=LOCATION_LIST)


@app.route('/building/<bid>')
def building_detail(bid):
    # load POIs from static JSON and find matching id
    pois_path = os.path.join(app.root_path, 'static', 'pois.json')
    try:
        with open(pois_path, 'r', encoding='utf-8') as f:
            data = json.load(f)
            pois = data.get('pois', [])
    except Exception:
        pois = []
    poi = next((p for p in pois if p.get('id')==bid or p.get('id')==str(bid)), None)
    if not poi:

        return redirect(url_for('buildings'))
    # add image list heuristic
    images = []
    for i in range(1,4):
        img = f"{poi['id']}-{i}.svg"
        img_path = os.path.join(app.root_path, 'static', 'images', img)
        if os.path.exists(img_path): images.append(img)
    poi['images'] = images
    poi.setdefault('description', '')
    return render_template('building.html', poi=poi, locations=LOCATION_LIST)


@app.route('/facilities')
def facilities():
    # Build facilities list dynamically from pois.json
    pois_path = os.path.join(app.root_path, 'static', 'pois.json')
    facilities = []
    try:
        with open(pois_path, 'r', encoding='utf-8') as f:
            data = json.load(f)
            pois = data.get('pois', [])
    except Exception:
        pois = []
    # group by category
    catMap = {}
    for p in pois:
        cat = p.get('category','Other')
        catMap.setdefault(cat, []).append(p)
    for k,v in catMap.items():
        facilities.append({'name': k, 'count': len(v), 'sample': v[0]})
    return render_template('facilities.html', facilities=facilities, locations=LOCATION_LIST)


@app.route('/about')
def about():
    return render_template('about.html', locations=LOCATION_LIST)


@app.route('/feedback', methods=['GET','POST'])
def feedback():
    saved = False
    if request.method == 'POST':
        # store feedback locally in a simple file for prototype
        fb = {'name': request.form.get('name'), 'email': request.form.get('email'), 'message': request.form.get('message')}
        fb_path = os.path.join(app.root_path, 'data')
        os.makedirs(fb_path, exist_ok=True)
        out = os.path.join(fb_path, 'feedback.jsonl')
        with open(out, 'a', encoding='utf-8') as f:
            f.write(json.dumps(fb, ensure_ascii=False) + '\n')
        saved = True
    return render_template('feedback.html', saved=saved, locations=LOCATION_LIST)


@app.route("/buildings")
def buildings():
    # Load POIs from static file and pass to template
    pois_path = os.path.join(app.root_path, 'static', 'pois.json')
    pois = []
    try:
        with open(pois_path, 'r', encoding='utf-8') as f:
            data = json.load(f)
            pois = data.get('pois', [])
    except Exception:
        pois = []
    return render_template("buildings.html", pois=pois, locations=LOCATION_LIST)


@app.route("/contact", methods=["GET","POST"])
def contact():
    msg = None
    if request.method == 'POST':
        name = request.form.get('name')
        email = request.form.get('email')
        message = request.form.get('message')
        # For prototype, just acknowledge receipt
        msg = f"Thanks {name or 'Guest'}, we received your message." 
    return render_template("contact.html", msg=msg)

@app.route("/directions")
def directions():
    origin = (request.args.get("origin") or "").strip()
    destination = (request.args.get("destination") or "").strip()
    mode = (request.args.get("mode") or "walking").strip()

    if not destination:
        return redirect("/")

    def to_param(v):
        if not v:
            return ""
        if "," in v and all(p.strip() for p in v.split(",")):
            return v
        if v in CAMPUS_COORDS:
            lat, lng = CAMPUS_COORDS[v]
            return f"{lat},{lng}"
        return v

    o = to_param(origin)
    d = to_param(destination)

    base = "https://www.google.com/maps/dir/?api=1"
    params = []
    if o:
        params.append(f"origin={o}")
    params.append(f"destination={d}")
    params.append(f"travelmode={mode}")
    url = base + "&" + "&".join(params)
    return redirect(url)

if __name__ == "__main__":
    app.run(debug=True)
