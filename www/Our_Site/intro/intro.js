const experience = document.getElementById("experience");
const canvas = document.getElementById("room");
const enter = document.getElementById("enter");
const enterSession = document.getElementById("enter-session");
const screen = document.getElementById("screen");
const display = document.getElementById("display");
const tester = document.getElementById("tester");
const brandScreens = document.querySelectorAll(".monitor-brand");
const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
const SCREEN_TABS = { project: "#project", session: "#session", crt: "#requests" };
const MONITOR_SLIDE_MS = 650;
const CRT_TRAVEL_MS = 1200;
const ZOOM_MS = 550;

experience.style.setProperty("--monitor-fade-duration", `${Math.min(MONITOR_SLIDE_MS / 2, 500)}ms`);

let state = "loading";
let room;
let resizeObserver;
let frame = 0;
let bootStartedAt;
let motion;
let view = { screen: "project", wide: true };
let projectionDirty = true;
let brandOpacity = { desk: 1, crt: 0 };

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
  enterSession.hidden = atCrt;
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
  const active = experience.dataset.screen;
  const projection = room.getDisplayProjection(active);
  positionSurface(screen, display, projection);
  for (const brand of brandScreens) {
    const name = brand.dataset.monitor;
    const isCrt = name === "crt";
    const opacity = isCrt ? brandOpacity.crt : brandOpacity.desk;
    if (opacity === 0) {
      brand.hidden = true;
      continue;
    }
    const isActive = name === active;
    const surface = brand.firstElementChild;
    surface.style.backgroundColor = !isActive && !isCrt ? "#fff" : "transparent";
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
}

function showTesterWhenLoaded() {
  const embedded = tester.contentDocument;
  if (embedded?.URL === "about:blank") return;
  if (embedded) {
    embedded.documentElement.classList.add("on-display");
    embedded.addEventListener("webserv:tab-request", requestTabSwitch);
    embedded.addEventListener("webserv:tab-change", followTab);
    embedded.addEventListener("keydown", handleEscape);
    embedded.documentElement.classList.toggle("display-scroll", state === "console");
    if (!tester.classList.contains("is-loaded")) selectDisplayTab(view.screen);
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

  if (motion?.betweenMonitors && progress >= .5) {
    motion.betweenMonitors = false;
    experience.dataset.screen = view.screen;
    selectDisplayTab(view.screen);
    experience.classList.remove("is-switching-monitor");
  }

  const startOpacity = motion?.startBrandOpacity ?? brandOpacity;
  const deskTarget = Number(view.wide && view.screen !== "crt");
  const crtTarget = Number(view.wide && view.screen === "crt");
  brandOpacity = {
    desk: startOpacity.desk + (deskTarget - startOpacity.desk) * progress,
    crt: startOpacity.crt + (crtTarget - startOpacity.crt) * progress
  };

  room.draw(view, progress, experience.dataset.screen, brandOpacity.desk > 0);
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
        const trigger = view.screen === "session" ? enterSession : enter;
        trigger.focus({ preventScroll: true });
      }
    }
  }
  if (motion || state === "booting") redraw();
}

function moveCamera(name, wide, betweenMonitors = false) {
  const crossesRoom = (view.screen === "crt") !== (name === "crt");
  let duration = ZOOM_MS;
  if (crossesRoom) duration = CRT_TRAVEL_MS;
  else if (betweenMonitors) duration = MONITOR_SLIDE_MS;
  view = { screen: name, wide };
  experience.classList.toggle("is-switching-monitor", betweenMonitors);
  if (!betweenMonitors) experience.dataset.screen = name;
  room.startMove(view, betweenMonitors);
  motion = {
    startedAt: performance.now(),
    duration: reducedMotion.matches ? 0 : duration,
    startBrandOpacity: brandOpacity,
    betweenMonitors
  };
  redraw();
}

function selectDisplayTab(name) {
  tester.contentDocument?.dispatchEvent(new CustomEvent("webserv:select-tab", { detail: SCREEN_TABS[name] }));
}

function canSwitchMonitor(name) {
  return state === "console" && view.screen !== "crt" && name !== "crt" && name !== view.screen;
}

function enterConsole(name) {
  const betweenMonitors = canSwitchMonitor(name);
  if (state !== "ready" && !betweenMonitors) return;
  openScreen(name, betweenMonitors);
  if (!betweenMonitors) selectDisplayTab(name);
}

function openScreen(name, betweenMonitors = false) {
  performance.mark("webserv:camera-start");
  changeState("approaching");
  setDisplayInteractive(false);
  enter.hidden = true;
  enterSession.hidden = true;
  experience.classList.remove("is-targeting");
  moveCamera(name, false, betweenMonitors);
}

function screenForTab(hash) {
  return Object.keys(SCREEN_TABS).find(screen => SCREEN_TABS[screen] === hash) || "project";
}

function requestTabSwitch(event) {
  const name = screenForTab(event.detail);
  if (!canSwitchMonitor(name)) return;
  event.preventDefault();
  enterConsole(name);
}

function followTab({ detail }) {
  const name = screenForTab(detail);
  if (name !== view.screen && (state === "ready" || state === "console" || state === "approaching")) {
    openScreen(name);
  }
}

function leaveConsole() {
  changeState("returning");
  setDisplayInteractive(false);
  moveCamera(experience.dataset.screen, true);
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

function pickScreen(event) {
  if (state === "ready") {
    const available = view.screen === "crt" ? ["crt"] : ["project", "session"];
    return room.pickDisplay(event, available);
  }
  if (state === "console" && view.screen !== "crt") {
    const neighbor = view.screen === "project" ? "session" : "project";
    return room.pickDisplay(event, [neighbor]);
  }
}

enter.addEventListener("click", () => enterConsole(view.screen === "crt" ? "crt" : "project"));
enterSession.addEventListener("click", () => enterConsole("session"));
window.addEventListener("keydown", handleEscape);
tester.addEventListener("load", showTesterWhenLoaded);
experience.addEventListener("click", event => {
  const name = pickScreen(event);
  if (name) enterConsole(name);
});
experience.addEventListener("pointermove", event => {
  experience.classList.toggle("is-targeting", Boolean(pickScreen(event)));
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
