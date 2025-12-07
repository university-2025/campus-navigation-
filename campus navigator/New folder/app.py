from flask import Flask, render_template, jsonify
import os, json

app = Flask(__name__)
BASE_DIR = os.path.dirname(os.path.abspath(__file__))

@app.route("/")
def index():
    return render_template("index.html")

@app.route("/api/buildings")
def buildings():
    with open(os.path.join(BASE_DIR, "buildings.json"), "r", encoding="utf-8") as f:
        return jsonify(json.load(f))

if __name__ == "__main__":
    app.run(debug=True)
