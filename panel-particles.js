(() => {
  "use strict";

  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const systems = [];
  let animationFrame = 0;
  let lastFrameTime = 0;

  const CONFIGS = [
    {
      id: "participantParticles",
      colors: ["142,230,247", "198,244,255", "255,255,255"],
      countDivisor: 12500
    },
    {
      id: "winnerParticles",
      colors: ["233,196,106", "248,228,167", "255,245,211"],
      countDivisor: 13500
    }
  ];

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init, { once: true });
  } else {
    init();
  }

  function init() {
    CONFIGS.forEach((config) => {
      const canvas = document.getElementById(config.id);
      const container = canvas?.parentElement;
      if (!canvas || !container) return;

      const system = {
        canvas,
        context: canvas.getContext("2d"),
        container,
        colors: config.colors,
        countDivisor: config.countDivisor,
        particles: [],
        width: 0,
        height: 0,
        dpr: 1
      };
      if (!system.context) return;

      systems.push(system);
      const observer = new ResizeObserver(() => {
        resizeSystem(system);
        if (reduceMotion) drawSystem(system, performance.now());
      });
      observer.observe(container);
      resizeSystem(system);
    });

    if (!systems.length) return;
    document.addEventListener("visibilitychange", handleVisibilityChange);
    if (reduceMotion) {
      systems.forEach((system) => drawSystem(system, performance.now()));
    } else {
      startAnimation();
    }
  }

  function resizeSystem(system) {
    const rect = system.container.getBoundingClientRect();
    const width = Math.max(1, Math.round(rect.width));
    const height = Math.max(1, Math.round(rect.height));
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const scaledWidth = Math.round(width * dpr);
    const scaledHeight = Math.round(height * dpr);

    if (system.canvas.width !== scaledWidth || system.canvas.height !== scaledHeight) {
      system.canvas.width = scaledWidth;
      system.canvas.height = scaledHeight;
    }
    system.context.setTransform(dpr, 0, 0, dpr, 0, 0);
    system.width = width;
    system.height = height;
    system.dpr = dpr;

    const targetCount = Math.max(16, Math.min(32, Math.round((width * height) / system.countDivisor)));
    while (system.particles.length < targetCount) {
      system.particles.push(createParticle(system, true));
    }
    if (system.particles.length > targetCount) {
      system.particles.length = targetCount;
    }
    system.particles.forEach((particle) => {
      particle.x = Math.min(particle.x, width);
      particle.y = Math.min(particle.y, height);
    });
  }

  function createParticle(system, initial = false) {
    const color = system.colors[Math.floor(Math.random() * system.colors.length)];
    return {
      x: Math.random() * system.width,
      y: initial ? Math.random() * system.height : system.height + Math.random() * 18,
      radius: 0.65 + Math.random() * 1.35,
      vx: (Math.random() - 0.5) * 0.09,
      vy: -(0.08 + Math.random() * 0.26),
      wave: 0.04 + Math.random() * 0.16,
      waveSpeed: 0.00045 + Math.random() * 0.0011,
      phase: Math.random() * Math.PI * 2,
      alpha: 0.16 + Math.random() * 0.42,
      twinkleSpeed: 0.0012 + Math.random() * 0.0026,
      sparkle: Math.random() < 0.2,
      rotation: Math.random() * Math.PI,
      color
    };
  }

  function startAnimation() {
    if (animationFrame || document.hidden) return;
    lastFrameTime = performance.now();
    animationFrame = window.requestAnimationFrame(frame);
  }

  function frame(now) {
    const delta = Math.min(2, Math.max(0.35, (now - lastFrameTime) / 16.667));
    lastFrameTime = now;
    systems.forEach((system) => {
      updateSystem(system, now, delta);
      drawSystem(system, now);
    });
    animationFrame = window.requestAnimationFrame(frame);
  }

  function updateSystem(system, now, delta) {
    system.particles.forEach((particle) => {
      particle.y += particle.vy * delta;
      particle.x += (
        particle.vx +
        Math.sin(now * particle.waveSpeed + particle.phase) * particle.wave
      ) * delta;

      if (particle.y < -10) {
        Object.assign(particle, createParticle(system, false));
        particle.x = Math.random() * system.width;
      }
      if (particle.x < -8) particle.x = system.width + 8;
      if (particle.x > system.width + 8) particle.x = -8;
    });
  }

  function drawSystem(system, now) {
    const { context, width, height } = system;
    context.clearRect(0, 0, width, height);
    context.save();
    context.globalCompositeOperation = "lighter";

    system.particles.forEach((particle) => {
      const twinkle = 0.62 + Math.sin(now * particle.twinkleSpeed + particle.phase) * 0.38;
      const alpha = Math.max(0.04, particle.alpha * twinkle);
      const haloRadius = particle.radius * (particle.sparkle ? 4.2 : 3.2);

      context.fillStyle = `rgba(${particle.color},${alpha * 0.13})`;
      context.beginPath();
      context.arc(particle.x, particle.y, haloRadius, 0, Math.PI * 2);
      context.fill();

      context.fillStyle = `rgba(${particle.color},${alpha})`;
      context.beginPath();
      context.arc(particle.x, particle.y, particle.radius, 0, Math.PI * 2);
      context.fill();

      if (particle.sparkle) {
        const arm = particle.radius * (3.6 + twinkle * 1.8);
        context.strokeStyle = `rgba(${particle.color},${alpha * 0.78})`;
        context.lineWidth = 0.55;
        context.save();
        context.translate(particle.x, particle.y);
        context.rotate(particle.rotation);
        context.beginPath();
        context.moveTo(-arm, 0);
        context.lineTo(arm, 0);
        context.moveTo(0, -arm);
        context.lineTo(0, arm);
        context.stroke();
        context.restore();
      }
    });

    context.restore();
  }

  function handleVisibilityChange() {
    if (document.hidden) {
      window.cancelAnimationFrame(animationFrame);
      animationFrame = 0;
    } else if (!reduceMotion) {
      startAnimation();
    }
  }
})();
