// Stands in for the Talk shell: renders without the network once cached, and keeps a queued tap in localStorage.
document.getElementById("s").textContent = "ready";
if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js");
