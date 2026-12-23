(() => {
  const canvas = document.getElementById("game-canvas");
  const ctx = canvas.getContext("2d");

  const hudLevel = document.getElementById("hud-level");
  const hudLocks = document.getElementById("hud-locks");
  const hudPressureBar = document.getElementById("hud-pressure-bar");
  const hudPressureText = document.getElementById("hud-pressure-text");
  const hudTimer = document.getElementById("hud-timer");
  const hudStatus = document.getElementById("hud-status");
  const topHintText = document.getElementById("top-hint-text");
  const btnRestart = document.getElementById("btn-restart");

  const overlay = document.getElementById("overlay");
  const overlayTitle = document.getElementById("overlay-title");
  const overlaySubtitle = document.getElementById("overlay-subtitle");
  const overlayStats = document.getElementById("overlay-stats");
  const btnPrimary = document.getElementById("btn-primary");
  const btnSecondary = document.getElementById("btn-secondary");

  const W = canvas.width;
  const H = canvas.height;
  const CX = W / 2;
  const CY = H / 2;

  const WAVELENGTH_MIN = 400;
  const WAVELENGTH_MAX = 700;

  function wavelengthToColor(nm) {
    if (nm < 450) return "#8a4fff";
    if (nm < 495) return "#38b6ff";
    if (nm < 570) return "#38ffa8";
    if (nm < 595) return "#ffd438";
    if (nm < 630) return "#ff8c38";
    return "#ff3b5c";
  }

  const LEVELS = [
    {
      id: 1,
      name: "Controlled Tutorial Room",
      subtitle: "Align spectroscope rigs to match absorption lines before decaying trails cycle.",
      pressureRate: 0.85,
      trailDelay: 15.0,
      rings: [195],
      splitLanes: false,
      rigs: [
        { id: "R1", x: CX - 195, y: CY, wavelength: 640 },
        { id: "R2", x: CX + 195, y: CY, wavelength: 580 }
      ],
      locks: [
        { id: "L1", label: "H-α", x: CX, y: CY - 195, targetNm: 656, tolNm: 45 },
        { id: "L2", label: "He-I", x: CX, y: CY + 195, targetNm: 587, tolNm: 45 }
      ],
      trails: [
        { ring: 195, angle: 0.8, speed: 0.42, arc: 0.35 },
        { ring: 195, angle: 3.9, speed: 0.42, arc: 0.35 }
      ]
    },
    {
      id: 2,
      name: "Split-Lane Cyclotron",
      subtitle: "Dual-target challenge across split containment rings under tighter pressure.",
      pressureRate: 1.55,
      trailDelay: 3.0,
      rings: [135, 235],
      splitLanes: true,
      rigs: [
        { id: "R1", x: CX - 235, y: CY, wavelength: 520 },
        { id: "R2", x: CX + 235, y: CY, wavelength: 580 },
        { id: "R3", x: CX, y: CY - 135, wavelength: 640 },
        { id: "R4", x: CX, y: CY + 135, wavelength: 450 }
      ],
      locks: [
        { id: "L1", label: "H-α", x: CX - 165, y: CY - 165, targetNm: 656, tolNm: 38 },
        { id: "L2", label: "He-I", x: CX + 165, y: CY - 165, targetNm: 587, tolNm: 38 },
        { id: "L3", label: "Ne-II", x: CX + 165, y: CY + 165, targetNm: 440, tolNm: 38 },
        { id: "L4", label: "Ar-III", x: CX - 165, y: CY + 165, targetNm: 515, tolNm: 38 }
      ],
      trails: [
        { ring: 135, angle: 0.3, speed: 0.65, arc: 0.38 },
        { ring: 135, angle: 3.4, speed: 0.65, arc: 0.38 },
        { ring: 235, angle: 1.4, speed: -0.55, arc: 0.4 },
        { ring: 235, angle: 4.5, speed: -0.55, arc: 0.4 }
      ]
    }
  ];

  const keys = {};
  const mouse = { x: CX, y: CY, down: false };

  let state = null;
  let lastTime = performance.now();

  function initLevel(index) {
    const cfg = LEVELS[index];
    state = {
      levelIndex: index,
      cfg,
      phase: "playing", // playing | level_clear | victory | gameover
      timer: 0,
      pressure: 12,
      peakPressure: 12,
      player: {
        x: CX,
        y: CY + (cfg.rings[0] - 45),
        vx: 0,
        vy: 0,
        radius: 13,
        speed: 235,
        invuln: 0
      },
      activeRig: null,
      rigs: cfg.rigs.map((r) => ({
        ...r,
        angle: Math.atan2(CY - r.y, CX - r.x),
        radius: 18,
        cooldown: 0
      })),
      locks: cfg.locks.map((l) => ({
        ...l,
        radius: 20,
        charge: 0,
        matched: false
      })),
      trails: cfg.trails.map((t) => ({ ...t })),
      sparks: []
    };

    overlay.classList.add("hidden");
    updateHUD();
  }

  function spawnSparks(x, y, color, count = 12) {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = 40 + Math.random() * 130;
      state.sparks.push({
        x,
        y,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd,
        life: 0.4 + Math.random() * 0.35,
        maxLife: 0.75,
        color
      });
    }
  }

  function dist(ax, ay, bx, by) {
    return Math.hypot(ax - bx, ay - by);
  }

  function angleDiff(a, b) {
    let d = a - b;
    while (d > Math.PI) d -= Math.PI * 2;
    while (d < -Math.PI) d += Math.PI * 2;
    return Math.abs(d);
  }

  function showOverlay(title, subtitle, primaryText, onPrimary) {
    overlayTitle.textContent = title;
    overlaySubtitle.textContent = subtitle;
    const matched = state.locks.filter((l) => l.matched).length;
    overlayStats.innerHTML = `
      <div class="stat-box">TIME<span></span><strong>${state.timer.toFixed(1)}s</strong></div>
      <div class="stat-box">PEAK PRESSURE<strong>${Math.round(state.peakPressure)}%</strong></div>
      <div class="stat-box">LOCKS MATCHED<strong>${matched} / ${state.locks.length}</strong></div>
      <div class="stat-box">LEVEL<strong>${state.cfg.id} / ${LEVELS.length}</strong></div>
    `;
    btnPrimary.textContent = primaryText;
    btnPrimary.onclick = onPrimary;
    btnSecondary.onclick = () => initLevel(state.levelIndex);
    overlay.classList.remove("hidden");
  }

  function update(dt) {
    if (!state || state.phase !== "playing") return;

    state.timer += dt;

    // Pressure buildup
    state.pressure += state.cfg.pressureRate * dt;
    if (state.pressure > state.peakPressure) state.peakPressure = state.pressure;
    if (state.pressure >= 100) {
      state.pressure = 100;
      state.phase = "gameover";
      showOverlay(
        "CONTAINMENT BREACH",
        "Central pressure exceeded the critical redline before all elemental locks were sealed.",
        "Retry Level [R]",
        () => initLevel(state.levelIndex)
      );
      updateHUD();
      return;
    }

    // Player movement
    const p = state.player;
    if (p.invuln > 0) p.invuln -= dt;

    let mx = 0;
    let my = 0;
    if (keys["KeyW"] || keys["ArrowUp"]) my -= 1;
    if (keys["KeyS"] || keys["ArrowDown"]) my += 1;
    if (keys["KeyA"] || keys["ArrowLeft"]) mx -= 1;
    if (keys["KeyD"] || keys["ArrowRight"]) mx += 1;

    if (mx !== 0 || my !== 0) {
      const len = Math.hypot(mx, my);
      mx /= len;
      my /= len;
    }

    p.x += mx * p.speed * dt;
    p.y += my * p.speed * dt;

    // Keep inside arena & outside central core
    const dCenter = dist(p.x, p.y, CX, CY);
    const minCore = 48;
    const maxArena = 278;
    if (dCenter < minCore) {
      const a = Math.atan2(p.y - CY, p.x - CX);
      p.x = CX + Math.cos(a) * minCore;
      p.y = CY + Math.sin(a) * minCore;
    } else if (dCenter > maxArena) {
      const a = Math.atan2(p.y - CY, p.x - CX);
      p.x = CX + Math.cos(a) * maxArena;
      p.y = CY + Math.sin(a) * maxArena;
    }

    // Find nearest rig in operating range
    let nearestRig = null;
    let bestD = 54;
    for (const r of state.rigs) {
      const d = dist(p.x, p.y, r.x, r.y);
      if (d < bestD) {
        bestD = d;
        nearestRig = r;
      }
    }
    state.activeRig = nearestRig;

    // Operate active rig
    if (nearestRig) {
      nearestRig.angle = Math.atan2(mouse.y - nearestRig.y, mouse.x - nearestRig.x);
      if (keys["KeyQ"]) nearestRig.wavelength = Math.max(WAVELENGTH_MIN, nearestRig.wavelength - 140 * dt);
      if (keys["KeyE"]) nearestRig.wavelength = Math.min(WAVELENGTH_MAX, nearestRig.wavelength + 140 * dt);
    }

    // Check beam -> lock alignment
    const dispersing = Boolean(nearestRig && (keys["Space"] || mouse.down));
    let statusMsg = nearestRig
      ? `RIG ${nearestRig.id} ACTIVE (${Math.round(nearestRig.wavelength)}nm) — AIM & HOLD SPACE/CLICK`
      : "MOVE TO A SPECTROSCOPE RIG TO OPERATE";

    if (topHintText) {
      if (!nearestRig) {
        topHintText.textContent = "STEP 1: Use WASD or Arrow Keys to move your blue drone onto a glowing Rig circle (R1, R2...).";
      } else if (!dispersing) {
        topHintText.textContent = `STEP 2: Aim Mouse at any unsealed Lock, tune nm with Q/E or Wheel (currently ${Math.round(nearestRig.wavelength)}nm), then HOLD Space or Click!`;
      } else {
        topHintText.textContent = "STEP 3: Keep aiming at the Lock until the green ring fills to 100%!";
      }
    }

    for (const l of state.locks) {
      if (l.matched) continue;
      let hit = false;
      if (dispersing && nearestRig) {
        const angToLock = Math.atan2(l.y - nearestRig.y, l.x - nearestRig.x);
        const dAng = angleDiff(nearestRig.angle, angToLock);
        const dNm = Math.abs(nearestRig.wavelength - l.targetNm);
        if (dAng < 0.38 && dNm <= l.tolNm) {
          hit = true;
          l.charge += dt * 2.2;
          statusMsg = `MATCHING ${l.label} ABSORPTION LINE... ${Math.min(100, Math.round(l.charge * 100))}%`;
          if (l.charge >= 1) {
            l.charge = 1;
            l.matched = true;
            state.pressure = Math.max(0, state.pressure - 25);
            spawnSparks(l.x, l.y, "#38ffa8", 22);
            statusMsg = `${l.label} ELEMENTAL LOCK SEALED! PRESSURE VENTED`;
          }
        }
      }
      if (!hit) {
        l.charge = Math.max(0, l.charge - dt * 0.25);
      }
    }

    hudStatus.textContent = statusMsg;

    // Update decaying particle trails
    const trailsActive = state.timer >= state.cfg.trailDelay;
    if (trailsActive) {
      for (const t of state.trails) {
        t.angle += t.speed * dt;
        // Collision check with player
        if (p.invuln <= 0) {
          const pDist = dist(p.x, p.y, CX, CY);
          if (Math.abs(pDist - t.ring) < 20) {
            const pAng = Math.atan2(p.y - CY, p.x - CX);
            if (angleDiff(pAng, t.angle) < t.arc * 0.5) {
              p.invuln = 1.1;
              state.pressure = Math.min(100, state.pressure + 6);
              const pushA = Math.atan2(p.y - CY, p.x - CX);
              p.x += Math.cos(pushA) * 24;
              p.y += Math.sin(pushA) * 24;
              spawnSparks(p.x, p.y, "#ff3b5c", 14);
            }
          }
        }
      }
    }

    // Update sparks
    for (let i = state.sparks.length - 1; i >= 0; i--) {
      const s = state.sparks[i];
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.life -= dt;
      if (s.life <= 0) state.sparks.splice(i, 1);
    }

    // Check win condition
    if (state.locks.every((l) => l.matched)) {
      if (state.levelIndex < LEVELS.length - 1) {
        state.phase = "level_clear";
        showOverlay(
          "CONTAINMENT RING STABILIZED",
          "Tutorial complete. Proceed to the Split-Lane Cyclotron challenge.",
          "Next Level →",
          () => initLevel(state.levelIndex + 1)
        );
      } else {
        state.phase = "victory";
        showOverlay(
          "CYCLOTRON SECURED",
          "All elemental locks matched across the split-lane containment rings!",
          "Play Again [R]",
          () => initLevel(0)
        );
      }
    }

    updateHUD();
  }

  function updateHUD() {
    if (!state) return;
    hudLevel.textContent = `${state.cfg.id} / ${LEVELS.length}`;
    const matched = state.locks.filter((l) => l.matched).length;
    hudLocks.textContent = `${matched} / ${state.locks.length}`;
    const pct = Math.min(100, Math.max(0, state.pressure));
    hudPressureBar.style.width = `${pct}%`;
    hudPressureText.textContent = `${Math.round(pct)}%`;
    hudPressureText.style.color = pct >= 85 ? "#ff3b5c" : pct >= 60 ? "#ffb830" : "#38e8ff";
    hudTimer.textContent = `${state.timer.toFixed(1)}s`;
  }

  function draw() {
    ctx.clearRect(0, 0, W, H);

    // Subtle radial grid
    ctx.strokeStyle = "rgba(30, 45, 68, 0.35)";
    ctx.lineWidth = 1;
    for (let r = 60; r <= 280; r += 55) {
      ctx.beginPath();
      ctx.arc(CX, CY, r, 0, Math.PI * 2);
      ctx.stroke();
    }

    if (!state) return;

    // Containment rings
    for (const r of state.cfg.rings) {
      ctx.strokeStyle = "rgba(56, 232, 255, 0.25)";
      ctx.lineWidth = 14;
      ctx.beginPath();
      ctx.arc(CX, CY, r, 0, Math.PI * 2);
      ctx.stroke();

      ctx.strokeStyle = "rgba(56, 232, 255, 0.65)";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(CX, CY, r, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Split-lane bridges
    if (state.cfg.splitLanes) {
      ctx.strokeStyle = "rgba(56, 232, 255, 0.22)";
      ctx.lineWidth = 10;
      for (let i = 0; i < 4; i++) {
        const a = (i * Math.PI) / 2;
        ctx.beginPath();
        ctx.moveTo(CX + Math.cos(a) * 135, CY + Math.sin(a) * 135);
        ctx.lineTo(CX + Math.cos(a) * 235, CY + Math.sin(a) * 235);
        ctx.stroke();
      }
    }

    // Central Pressure Core
    const pRatio = state.pressure / 100;
    const coreColor = pRatio > 0.85 ? "#ff3b5c" : pRatio > 0.6 ? "#ffb830" : "#38e8ff";
    ctx.fillStyle = "rgba(10, 18, 30, 0.95)";
    ctx.beginPath();
    ctx.arc(CX, CY, 42, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = coreColor;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(CX, CY, 42, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * pRatio);
    ctx.stroke();

    ctx.fillStyle = coreColor;
    ctx.font = "bold 13px Segoe UI, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText(`${Math.round(state.pressure)}%`, CX, CY + 5);

    // Decaying Particle Trails
    const trailsActive = state.timer >= state.cfg.trailDelay;
    for (const t of state.trails) {
      ctx.save();
      ctx.strokeStyle = trailsActive ? "rgba(255, 59, 92, 0.78)" : "rgba(255, 184, 48, 0.22)";
      ctx.lineWidth = trailsActive ? 12 : 6;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.arc(CX, CY, t.ring, t.angle - t.arc / 2, t.angle + t.arc / 2);
      ctx.stroke();
      ctx.restore();
    }

    // Active Dispersion Beam
    const dispersing = Boolean(state.activeRig && (keys["Space"] || mouse.down));
    if (state.activeRig) {
      const r = state.activeRig;
      const beamLen = 360;
      const col = wavelengthToColor(r.wavelength);
      ctx.save();
      ctx.translate(r.x, r.y);
      ctx.rotate(r.angle);

      // Aim guide
      ctx.strokeStyle = "rgba(255,255,255,0.18)";
      ctx.setLineDash([5, 6]);
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(beamLen, 0);
      ctx.stroke();
      ctx.setLineDash([]);

      if (dispersing) {
        const grad = ctx.createLinearGradient(0, 0, beamLen, 0);
        grad.addColorStop(0, col);
        grad.addColorStop(1, "rgba(56, 232, 255, 0)");
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.moveTo(0, -4);
        ctx.lineTo(beamLen, -34);
        ctx.lineTo(beamLen, 34);
        ctx.lineTo(0, 4);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
    }

    // Spectroscope Rigs
    for (const r of state.rigs) {
      const isActive = state.activeRig === r;
      ctx.fillStyle = isActive ? "#183252" : "#0e1a2d";
      ctx.strokeStyle = isActive ? "#38e8ff" : "#3a547a";
      ctx.lineWidth = isActive ? 3 : 2;
      ctx.beginPath();
      ctx.arc(r.x, r.y, r.radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = wavelengthToColor(r.wavelength);
      ctx.beginPath();
      ctx.arc(r.x, r.y, 6, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = "#e6f0ff";
      ctx.font = "bold 11px Segoe UI, sans-serif";
      ctx.textAlign = "center";
      ctx.fillText(`${r.id} ${Math.round(r.wavelength)}nm`, r.x, r.y - 24);
    }

    // Elemental Locks
    for (const l of state.locks) {
      const targetCol = wavelengthToColor(l.targetNm);
      ctx.fillStyle = l.matched ? "rgba(56, 255, 168, 0.2)" : "rgba(14, 21, 34, 0.9)";
      ctx.strokeStyle = l.matched ? "#38ffa8" : targetCol;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(l.x, l.y, l.radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      if (!l.matched && l.charge > 0) {
        ctx.strokeStyle = "#38ffa8";
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.arc(l.x, l.y, l.radius + 5, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * l.charge);
        ctx.stroke();
      }

      ctx.fillStyle = "#ffffff";
      ctx.font = "bold 11px Segoe UI, sans-serif";
      ctx.textAlign = "center";
      ctx.fillText(`${l.label} (${l.targetNm}nm)`, l.x, l.y - 26);
    }

    // Player Operator
    const p = state.player;
    ctx.save();
    if (p.invuln > 0 && Math.floor(p.invuln * 15) % 2 === 0) {
      ctx.globalAlpha = 0.45;
    }
    ctx.fillStyle = "#38e8ff";
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.restore();

    // Sparks
    for (const s of state.sparks) {
      ctx.globalAlpha = Math.max(0, s.life / s.maxLife);
      ctx.fillStyle = s.color;
      ctx.beginPath();
      ctx.arc(s.x, s.y, 3, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  function loop(now) {
    const dt = Math.min(0.05, (now - lastTime) / 1000);
    lastTime = now;
    update(dt);
    draw();
    requestAnimationFrame(loop);
  }

  // Input listeners
  window.addEventListener("keydown", (e) => {
    keys[e.code] = true;
    if (e.code === "KeyR") {
      initLevel(state ? state.levelIndex : 0);
    }
    if (["Space", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(e.code)) {
      e.preventDefault();
    }
  });

  window.addEventListener("keyup", (e) => {
    keys[e.code] = false;
  });

  canvas.addEventListener("mousemove", (e) => {
    const rect = canvas.getBoundingClientRect();
    mouse.x = ((e.clientX - rect.left) / rect.width) * W;
    mouse.y = ((e.clientY - rect.top) / rect.height) * H;
  });

  canvas.addEventListener("mousedown", () => {
    mouse.down = true;
  });

  window.addEventListener("mouseup", () => {
    mouse.down = false;
  });

  // Touch aiming on canvas
  function updateTouchAim(e) {
    if (!e.touches || e.touches.length === 0) return;
    const rect = canvas.getBoundingClientRect();
    const t = e.touches[0];
    mouse.x = ((t.clientX - rect.left) / rect.width) * W;
    mouse.y = ((t.clientY - rect.top) / rect.height) * H;
  }

  canvas.addEventListener("touchstart", (e) => {
    e.preventDefault();
    updateTouchAim(e);
  }, { passive: false });

  canvas.addEventListener("touchmove", (e) => {
    e.preventDefault();
    updateTouchAim(e);
  }, { passive: false });

  // Mobile on-screen buttons
  document.querySelectorAll(".touch-btn").forEach((btn) => {
    const code = btn.getAttribute("data-key");
    const press = (e) => {
      e.preventDefault();
      keys[code] = true;
    };
    const release = (e) => {
      e.preventDefault();
      keys[code] = false;
    };
    btn.addEventListener("touchstart", press, { passive: false });
    btn.addEventListener("touchend", release, { passive: false });
    btn.addEventListener("touchcancel", release, { passive: false });
    btn.addEventListener("mousedown", press);
    btn.addEventListener("mouseup", release);
    btn.addEventListener("mouseleave", release);
  });

  canvas.addEventListener(
    "wheel",
    (e) => {
      if (state && state.activeRig) {
        e.preventDefault();
        state.activeRig.wavelength = Math.max(
          WAVELENGTH_MIN,
          Math.min(WAVELENGTH_MAX, state.activeRig.wavelength - Math.sign(e.deltaY) * 14)
        );
      }
    },
    { passive: false }
  );

  btnRestart.addEventListener("click", () => {
    initLevel(state ? state.levelIndex : 0);
  });

  initLevel(0);
  requestAnimationFrame(loop);
})();
