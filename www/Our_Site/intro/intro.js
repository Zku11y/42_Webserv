const experience = document.getElementById("experience");
const canvas = document.getElementById("room");
const enter = document.getElementById("enter");
const back = document.getElementById("back");
const crt = document.getElementById("crt");
const display = document.getElementById("display");
const tester = document.getElementById("tester");
const credits = document.getElementById("credits");
const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");

let state = "loading";
let room;
let resizeObserver;
let frame = 0;
let bootStartedAt;
let motion;
let approach = 0;
let projectionDirty = true;

function changeState(next) {
  state = next;
  experience.dataset.state = next;
}

function redraw() {
  if (!frame) frame = requestAnimationFrame(draw);
}

function smoothStep(progress) {
  const time = Math.min(Math.max(progress, 0), 1);
  return time * time * (3 - 2 * time);
}

function boot(now) {
  const elapsed = now - bootStartedAt;
  const rack = reducedMotion.matches ? Number(elapsed >= 240) : smoothStep((elapsed - 240) / 320);
  room.setRackPower(rack);

  if (rack === 1) {
    performance.measure("webserv:console-ready", "webserv:intro-start");
    enter.hidden = false;
    changeState("ready");
  }
}

function positionDisplay() {
  const projection = room.getDisplayProjection();
  crt.hidden = !projection;
  if (!projection) return;
  display.style.transform = projection.transform;
  crt.style.clipPath = projection.clipPath;
}

function createCurvatureMap() {
  const texture = document.createElement("canvas");
  const size = 128;
  texture.width = texture.height = size;
  const context = texture.getContext("2d");
  const map = context.createImageData(size, size);
  // Red and green encode small horizontal and vertical offsets near the glass edges.
  for (let row = 0; row < size; row++) {
    const y = 2 * (row + .5) / size - 1;
    for (let column = 0; column < size; column++) {
      const x = 2 * (column + .5) / size - 1;
      const radiusSquared = (x * x + y * y) / 2;
      const offset = 126 * radiusSquared * radiusSquared;
      const pixel = (row * size + column) * 4;
      map.data[pixel] = 127.5 + x * offset;
      map.data[pixel + 1] = 127.5 + y * offset;
      map.data[pixel + 3] = 255;
    }
  }
  context.putImageData(map, 0, 0);
  document.getElementById("crt-displacement").setAttribute("href", texture.toDataURL());
  tester.style.filter = "url(#crt-curvature)";
}

function showTesterWhenLoaded() {
  const embedded = tester.contentDocument;
  if (!embedded || embedded.URL !== "about:blank") tester.classList.add("is-loaded");
}

function showConsole() {
  changeState("console");
  crt.inert = false;
  back.hidden = false;
  credits.hidden = false;
  if (document.activeElement === document.body) tester.focus({ preventScroll: true });
}

function draw(now) {
  frame = 0;
  if (state === "unavailable") return;
  if (state === "booting" && bootStartedAt !== undefined) boot(now);

  let arrived = false;
  if (motion) {
    const elapsed = Math.max(0, now - motion.startedAt);
    const amount = motion.duration ? smoothStep(elapsed / motion.duration) : 1;
    approach = motion.destination === 1 ? amount : 1 - amount;
    arrived = amount === 1;
  }

  room.draw(approach);
  if (projectionDirty || motion) {
    positionDisplay();
    projectionDirty = false;
  }
  if (state === "booting" && bootStartedAt === undefined) bootStartedAt = performance.now();
  if (arrived) {
    if (motion.destination === 1) {
      performance.measure("webserv:camera-move", "webserv:camera-start");
      showConsole();
    } else {
      changeState("ready");
      enter.hidden = false;
      if (document.activeElement === document.body) enter.focus({ preventScroll: true });
    }
    motion = undefined;
  }
  if (motion || state === "booting") redraw();
}

function moveCamera(destination) {
  motion = {
    destination,
    startedAt: performance.now(),
    duration: reducedMotion.matches ? 0 : 850
  };
  redraw();
}

function enterConsole() {
  if (state !== "ready") return;
  performance.mark("webserv:camera-start");
  changeState("approaching");
  enter.hidden = true;
  canvas.classList.remove("is-targeting");
  moveCamera(1);
}

function leaveConsole() {
  if (state !== "console") return;
  changeState("returning");
  crt.inert = true;
  back.hidden = true;
  credits.hidden = true;
  credits.querySelector("details").open = false;
  moveCamera(0);
}

function showFallback(error) {
  console.warn("The 3D room could not load.", error);
  changeState("unavailable");
  if (resizeObserver) resizeObserver.disconnect();
  cancelAnimationFrame(frame);
  location.replace(tester.src);
}

enter.addEventListener("click", enterConsole);
back.addEventListener("click", leaveConsole);
tester.addEventListener("load", showTesterWhenLoaded);
canvas.addEventListener("click", event => {
  if (state === "ready" && room.hitsScreen(event)) enterConsole();
});
canvas.addEventListener("pointermove", event => {
  canvas.classList.toggle("is-targeting", state === "ready" && room.hitsScreen(event));
});
canvas.addEventListener("pointerleave", () => canvas.classList.remove("is-targeting"));
canvas.addEventListener("webglcontextlost", event => showFallback(event.type));

async function start() {
  performance.mark("webserv:intro-start");
  try {
    const embedded = tester.contentDocument;
    if (embedded && embedded.readyState === "complete") showTesterWhenLoaded();
    createCurvatureMap();
    const { loadRoom } = await import("./room.js");
    room = await loadRoom(canvas);
    if (state === "unavailable") return;
    performance.measure("webserv:load-models", "webserv:intro-start");

    resizeObserver = new ResizeObserver(() => {
      const size = room.resize(experience.clientWidth, experience.clientHeight);
      display.style.width = `${size.width}px`;
      display.style.height = `${size.height}px`;
      projectionDirty = true;
      redraw();
    });
    resizeObserver.observe(experience);
    changeState("booting");
  } catch (error) {
    showFallback(error);
  }
}

start();
