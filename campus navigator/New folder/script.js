function getDirections() {
  let start = document.getElementById("start").value;
  let end = document.getElementById("end").value;

  if (start === "Select starting point" || end === "Select destination") {
    alert("Please select both places.");
    return;
  }

  alert(`Getting directions from ${start} to ${end}...`);
}
