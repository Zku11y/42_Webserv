const experience = document.getElementById("experience");
const canvas = document.getElementById("room");
const enter = document.getElementById("enter");
const back = document.getElementById("back");
const screen = document.getElementById("screen");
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
let view = { screen: "monitor", wide: true };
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
  const projection = room.getDisplayProjection(experience.dataset.screen);
  screen.hidden = !projection;
  if (!projection) return;
  display.style.width = `${projection.width}px`;
  display.style.height = `${projection.height}px`;
  display.style.transform = projection.transform;
  screen.style.clipPath = projection.clipPath;
}

function setDisplayInteractive(interactive) {
  screen.inert = !interactive;
  const embedded = tester.contentDocument;
  if (!embedded?.body) return;
  const root = embedded.documentElement;
  const wasInteractive = root.classList.contains("display-scroll");
  if (wasInteractive === interactive) return;
  const offset = (wasInteractive ? embedded.body : embedded.scrollingElement).scrollTop;
  root.classList.toggle("display-scroll", interactive);
  const scrollContainer = interactive ? embedded.body : embedded.scrollingElement;
  scrollContainer.scrollTop = offset;
}

function showTesterWhenLoaded() {
  const embedded = tester.contentDocument;
  if (embedded?.URL === "about:blank") return;
  if (embedded) {
    embedded.documentElement.classList.add("on-display");
    embedded.addEventListener("webserv:tab-change", followTab);
    embedded.addEventListener("keydown", handleEscape);
    embedded.documentElement.classList.toggle("display-scroll", state === "console");
    if (state === "console" || state === "ready") {
      followTab({ detail: embedded.defaultView.location.hash });
    }
  }
  tester.classList.add("is-loaded");
}

function showConsole() {
  changeState("console");
  setDisplayInteractive(true);
  showTesterWhenLoaded();
  if (state !== "console") return;
  back.hidden = false;
  credits.hidden = false;
  if (document.activeElement === document.body) {
    const activeTab = tester.contentDocument?.querySelector('[role="tab"][aria-selected="true"]');
    activeTab?.focus({ preventScroll: true });
  }
}

function draw(now) {
  frame = 0;
  if (state === "unavailable") return;
  if (state === "booting" && bootStartedAt !== undefined) boot(now);

  let progress = 1;
  if (motion) {
    const elapsed = Math.max(0, now - motion.startedAt);
    progress = motion.duration ? smoothStep(elapsed / motion.duration) : 1;
  }

  room.draw(view, progress);
  if (projectionDirty || motion) {
    positionDisplay();
    projectionDirty = false;
  }
  if (state === "booting" && bootStartedAt === undefined) bootStartedAt = performance.now();
  if (motion && progress === 1) {
    motion = undefined;
    if (!view.wide) {
      performance.measure("webserv:camera-move", "webserv:camera-start");
      showConsole();
    } else {
      changeState("ready");
      enter.textContent = view.screen === "crt" ? "Zoom in on the CRT" : "Zoom in on the monitor";
      enter.hidden = false;
      if (document.activeElement === document.body) enter.focus({ preventScroll: true });
    }
  }
  if (motion || state === "booting") redraw();
}

function moveCamera(name, wide) {
  const duration = view.screen === name ? 850 : 1200;
  view = { screen: name, wide };
  experience.dataset.screen = name;
  room.startMove(view);
  motion = {
    startedAt: performance.now(),
    duration: reducedMotion.matches ? 0 : duration
  };
  redraw();
}

function enterConsole() {
  if (state !== "ready") return;
  openScreen(view.screen);
}

function openScreen(name) {
  performance.mark("webserv:camera-start");
  changeState("approaching");
  setDisplayInteractive(false);
  enter.hidden = true;
  back.hidden = false;
  canvas.classList.remove("is-targeting");
  moveCamera(name, false);
}

function followTab({ detail }) {
  const name = detail === "#requests" ? "crt" : "monitor";
  if (name !== view.screen && (state === "ready" || state === "console" || state === "approaching")) {
    openScreen(name);
  }
}

function leaveConsole() {
  if (state !== "console" && state !== "approaching") return;
  changeState("returning");
  setDisplayInteractive(false);
  back.hidden = true;
  credits.hidden = true;
  credits.querySelector("details").open = false;
  moveCamera(view.screen, true);
}

function handleEscape(event) {
  if (event.key !== "Escape" || event.defaultPrevented) return;
  if (state !== "console" && state !== "approaching") return;
  event.preventDefault();
  leaveConsole();
}

function showFallback(error) {
  console.warn("The 3D room could not load.", error);
  changeState("unavailable");
  if (resizeObserver) resizeObserver.disconnect();
  cancelAnimationFrame(frame);
  location.replace(tester.src.split("#")[0]);
}

enter.addEventListener("click", enterConsole);
back.addEventListener("click", leaveConsole);
window.addEventListener("keydown", handleEscape);
tester.addEventListener("load", showTesterWhenLoaded);
canvas.addEventListener("click", event => {
  if (state === "ready" && room.hitsDisplay(event, view.screen)) enterConsole();
});
canvas.addEventListener("pointermove", event => {
  canvas.classList.toggle("is-targeting", state === "ready" && room.hitsDisplay(event, view.screen));
});
canvas.addEventListener("pointerleave", () => canvas.classList.remove("is-targeting"));
canvas.addEventListener("webglcontextlost", event => showFallback(event.type));

async function start() {
  performance.mark("webserv:intro-start");
  try {
    const embedded = tester.contentDocument;
    if (embedded && embedded.readyState === "complete") showTesterWhenLoaded();
    const { loadRoom } = await import("./room.js");
    room = await loadRoom(canvas);
    if (state === "unavailable") return;
    performance.measure("webserv:load-models", "webserv:intro-start");

    resizeObserver = new ResizeObserver(() => {
      room.resize(experience.clientWidth, experience.clientHeight);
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
