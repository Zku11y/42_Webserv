const experience = document.getElementById("experience");
const canvas = document.getElementById("room");
const enter = document.getElementById("enter");
const screen = document.getElementById("screen");
const display = document.getElementById("display");
const tester = document.getElementById("tester");
const brandScreens = document.querySelectorAll(".monitor-brand");
const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
const TAB_SCREENS = { "#project": "monitor", "#requests": "crt", "#session": "crt" };
const CRT_TRAVEL_MS = 1200;
const ZOOM_MS = 550;

let state = "loading";
let room;
let resizeObserver;
let frame = 0;
let bootStartedAt;
let motion;
let view = { screen: "monitor", wide: true };
let projectionDirty = true;
let brandOpacity = 1;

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
    showWide();
  }
}

function showWide() {
  changeState("ready");
  const atCrt = view.screen === "crt";
  enter.textContent = atCrt ? "Zoom in on the CRT" : "Zoom in on the Project monitor";
  enter.hidden = false;
}

function positionSurface(wrapper, surface, projection) {
  wrapper.hidden = !projection;
  if (!projection) return;
  surface.style.width = `${projection.width}px`;
  surface.style.height = `${projection.height}px`;
  surface.style.transform = projection.transform;
  wrapper.style.clipPath = projection.clipPath;
}

function positionDisplays() {
  const active = view.screen;
  const projection = room.getDisplayProjection(active);
  positionSurface(screen, display, projection);
  for (const brand of brandScreens) {
    const name = brand.dataset.monitor;
    const isActive = name === active;
    const opacity = isActive ? brandOpacity : 1;
    if (opacity === 0) {
      brand.hidden = true;
      continue;
    }
    const surface = brand.firstElementChild;
    surface.style.setProperty("--brand-opacity", opacity);
    positionSurface(brand, surface, isActive ? projection : room.getDisplayProjection(name));
  }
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
  if (interactive) embedded.dispatchEvent(new Event("webserv:display-open"));
}

function showTesterWhenLoaded() {
  const embedded = tester.contentDocument;
  if (!embedded || embedded.URL === "about:blank") return;
  embedded.documentElement.classList.add("on-display");
  embedded.addEventListener("webserv:tab-change", followTab);
  embedded.addEventListener("keydown", handleEscape);
  tester.classList.add("is-loaded");
  followTab({ detail: embedded.defaultView.location.hash });
  setDisplayInteractive(state === "console");
}

function showConsole() {
  changeState("console");
  setDisplayInteractive(true);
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

  const targetOpacity = view.wide ? 1 : 0;
  const startOpacity = motion?.startBrandOpacity ?? targetOpacity;
  brandOpacity = startOpacity + (targetOpacity - startOpacity) * progress;

  room.draw(view, progress);
  if (projectionDirty || motion) {
    positionDisplays();
    projectionDirty = false;
  }
  if (state === "booting" && bootStartedAt === undefined) bootStartedAt = performance.now();
  if (motion && progress === 1) {
    motion = undefined;
    if (!view.wide) {
      performance.measure("webserv:camera-move", "webserv:camera-start");
      showConsole();
    } else {
      showWide();
      if (document.activeElement === document.body) {
        enter.focus({ preventScroll: true });
      }
    }
  }
  if (motion || state === "booting") redraw();
}

function moveCamera(name, wide) {
  const crossesRoom = name !== view.screen;
  const duration = crossesRoom ? CRT_TRAVEL_MS : ZOOM_MS;
  if (crossesRoom) brandOpacity = 1;
  view = { screen: name, wide };
  experience.dataset.screen = name;
  room.startMove(view);
  motion = {
    startedAt: performance.now(),
    duration: reducedMotion.matches ? 0 : duration,
    startBrandOpacity: brandOpacity
  };
  redraw();
}

function enterConsole() {
  if (state === "ready") openScreen(view.screen);
}

function openScreen(name) {
  performance.mark("webserv:camera-start");
  changeState("approaching");
  setDisplayInteractive(false);
  enter.hidden = true;
  experience.classList.remove("is-targeting");
  moveCamera(name, false);
}

function followTab({ detail }) {
  const name = TAB_SCREENS[detail] || "monitor";
  if (name !== view.screen && ["ready", "console", "approaching", "returning"].includes(state)) {
    openScreen(name);
  }
}

function leaveConsole() {
  changeState("returning");
  setDisplayInteractive(false);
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
  location.replace(tester.src);
}

function canZoomIn(event) {
  return state === "ready" && room.hitsDisplay(event, view.screen);
}

enter.addEventListener("click", enterConsole);
window.addEventListener("keydown", handleEscape);
tester.addEventListener("load", showTesterWhenLoaded);
experience.addEventListener("click", event => {
  if (canZoomIn(event)) enterConsole();
});
experience.addEventListener("pointermove", event => {
  experience.classList.toggle("is-targeting", canZoomIn(event));
});
experience.addEventListener("pointerleave", () => experience.classList.remove("is-targeting"));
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
