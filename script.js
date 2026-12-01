const canvas = document.getElementById("gameCanvas");
const GAME_WIDTH = canvas.width;
const GAME_HEIGHT = canvas.height;
const GAME_NAME = "Rick Space";
const LEVEL_TARGETS = [10, 15, 20];
const context = canvas.getContext("2d");
const scoreValue = document.getElementById("scoreValue");
const bestValue = document.getElementById("bestValue");
const soundButton = document.getElementById("soundButton");
const livesCard = document.getElementById("livesCard");
const levelValue = document.getElementById("levelValue");
const phaseProgress = document.getElementById("phaseProgress");
const phaseToast = document.getElementById("phaseToast");
const overlay = document.getElementById("gameOverlay");
const overlayTitle = document.getElementById("overlayTitle");
const overlayMessage = document.getElementById("overlayMessage");
const playButton = document.getElementById("playButton");
const pauseButton = document.getElementById("pauseButton");
const pauseIcon = document.getElementById("pauseIcon");

const keysPressed = new Set();
const starLayers = [
  { stars: createStars(110, 0.45, 0.9, 7, 17, 0.22, 0.48), streaks: false },
  { stars: createStars(68, 0.8, 1.5, 20, 38, 0.32, 0.68), streaks: false },
  { stars: createStars(32, 1.3, 2.2, 45, 76, 0.48, 0.9), streaks: true }
];

const player = {
  x: GAME_WIDTH / 2,
  y: GAME_HEIGHT - 62,
  speed: 430,
  radius: 15
};

let meteors = [];
let shots = [];
let particles = [];
let shockwaves = [];
let gameState = "ready";
let elapsedTime = 0;
let visualTime = 0;
let currentScore = 0;
let bonusPoints = 0;
let bestScore = loadBestScore();
let spawnTimer = 0;
let shotCooldown = 0;
let lives = 3;
let level = 1;
let destroyedThisLevel = 0;
let invulnerabilityTime = 0;
let phaseMessageTime = 0;
let screenShakeTime = 0;
let screenShakeDuration = 0;
let screenShakePower = 0;
let lastFrameTime = 0;
let animationFrameId = 0;
let audioContext = null;
let masterGain = null;
let soundMuted = false;

function initializeAudio() {
  const AudioContextConstructor = window.AudioContext || window.webkitAudioContext;
  if (!AudioContextConstructor) return;

  if (!audioContext || audioContext.state === "closed") {
    try {
      audioContext = new AudioContextConstructor();
      masterGain = audioContext.createGain();
      masterGain.gain.value = soundMuted ? 0 : 0.45;
      masterGain.connect(audioContext.destination);
    } catch (error) {
      audioContext = null;
      masterGain = null;
      console.warn("Não foi possível inicializar o áudio do jogo.", error);
      return;
    }
  }

  if (audioContext.state === "suspended") {
    audioContext.resume().catch((error) => {
      console.warn("Não foi possível ativar o áudio do jogo.", error);
    });
  }
}

function playTone(startFrequency, endFrequency, duration, type, volume, delay = 0) {
  if (!audioContext || !masterGain || soundMuted || audioContext.state !== "running") return;

  const startAt = audioContext.currentTime + delay;
  const oscillator = audioContext.createOscillator();
  const envelope = audioContext.createGain();
  oscillator.type = type;
  oscillator.frequency.setValueAtTime(startFrequency, startAt);
  oscillator.frequency.exponentialRampToValueAtTime(Math.max(1, endFrequency), startAt + duration);
  envelope.gain.setValueAtTime(0.0001, startAt);
  envelope.gain.exponentialRampToValueAtTime(volume, startAt + 0.012);
  envelope.gain.exponentialRampToValueAtTime(0.0001, startAt + duration);
  oscillator.connect(envelope);
  envelope.connect(masterGain);
  oscillator.start(startAt);
  oscillator.stop(startAt + duration + 0.02);
}

function playNoiseBurst(duration, volume, startCutoff, endCutoff) {
  if (!audioContext || !masterGain || soundMuted || audioContext.state !== "running") return;

  const frameCount = Math.max(1, Math.floor(audioContext.sampleRate * duration));
  const buffer = audioContext.createBuffer(1, frameCount, audioContext.sampleRate);
  const samples = buffer.getChannelData(0);
  for (let index = 0; index < frameCount; index += 1) {
    samples[index] = (Math.random() * 2 - 1) * (1 - index / frameCount);
  }

  const source = audioContext.createBufferSource();
  const filter = audioContext.createBiquadFilter();
  const envelope = audioContext.createGain();
  const startAt = audioContext.currentTime;
  source.buffer = buffer;
  filter.type = "lowpass";
  filter.frequency.setValueAtTime(startCutoff, startAt);
  filter.frequency.exponentialRampToValueAtTime(endCutoff, startAt + duration);
  envelope.gain.setValueAtTime(0.0001, startAt);
  envelope.gain.exponentialRampToValueAtTime(volume, startAt + 0.008);
  envelope.gain.exponentialRampToValueAtTime(0.0001, startAt + duration);
  source.connect(filter);
  filter.connect(envelope);
  envelope.connect(masterGain);
  source.start(startAt);
  source.stop(startAt + duration);
}

function playLaserSound() {
  playTone(800, 150, 0.12, "sawtooth", 0.18);
}

function playAsteroidExplosionSound() {
  playNoiseBurst(0.24, 0.28, 900, 130);
  playTone(125, 48, 0.22, "triangle", 0.2);
}

function playDamageSound() {
  playNoiseBurst(0.32, 0.24, 650, 90);
  playTone(190, 52, 0.38, "sawtooth", 0.14);
  playTone(82, 38, 0.34, "triangle", 0.2, 0.015);
}

function playPhaseJingle() {
  playTone(440, 440, 0.18, "sine", 0.16, 0);
  playTone(554, 554, 0.2, "sine", 0.16, 0.16);
  playTone(659, 659, 0.28, "sine", 0.18, 0.33);
}

function playVictoryJingle() {
  playTone(523, 523, 0.2, "sine", 0.17, 0);
  playTone(659, 659, 0.2, "sine", 0.17, 0.18);
  playTone(784, 784, 0.38, "sine", 0.2, 0.36);
}

function updateSoundButton() {
  soundButton.classList.toggle("is-muted", soundMuted);
  soundButton.setAttribute("aria-pressed", String(soundMuted));
  const label = soundMuted ? "Ativar som" : "Silenciar som";
  soundButton.setAttribute("aria-label", label);
  soundButton.title = label;
}

function updatePauseButton(paused) {
  pauseIcon.textContent = paused ? "▶" : "⏸";
  const label = paused ? "Continuar" : "Pausar";
  pauseButton.setAttribute("aria-label", label);
  pauseButton.title = paused ? "Continuar (P ou Esc)" : "Pausar (P ou Esc)";
}

soundButton.addEventListener("click", () => {
  soundMuted = !soundMuted;
  if (masterGain && audioContext) {
    masterGain.gain.setTargetAtTime(
      soundMuted ? 0 : 0.45,
      audioContext.currentTime,
      0.025
    );
  }
  updateSoundButton();
});

function createStars(count, minSize, maxSize, minSpeed, maxSpeed, minAlpha, maxAlpha) {
  return Array.from({ length: count }, () => ({
    x: Math.random() * GAME_WIDTH,
    y: Math.random() * GAME_HEIGHT,
    size: minSize + Math.random() * (maxSize - minSize),
    speed: minSpeed + Math.random() * (maxSpeed - minSpeed),
    alpha: minAlpha + Math.random() * (maxAlpha - minAlpha),
    phase: Math.random() * Math.PI * 2
  }));
}

function updatePhaseDisplay() {
  levelValue.textContent = String(level);
  phaseProgress.textContent = `${destroyedThisLevel}/${LEVEL_TARGETS[level - 1]}`;
}

function completeMeteor() {
  destroyedThisLevel += 1;
  if (destroyedThisLevel < LEVEL_TARGETS[level - 1]) {
    updatePhaseDisplay();
    return;
  }

  if (level === LEVEL_TARGETS.length) {
    updatePhaseDisplay();
    playVictoryJingle();
    winGame();
    return;
  }

  playPhaseJingle();
  level += 1;
  destroyedThisLevel = 0;
  phaseMessageTime = 1.8;
  phaseToast.hidden = false;
  updatePhaseDisplay();
}

bestValue.textContent = String(bestScore);

function loadBestScore() {
  try {
    const storedScore = Number(window.localStorage.getItem("meteors-best-score"));
    return Number.isFinite(storedScore) ? Math.max(0, Math.floor(storedScore)) : 0;
  } catch (error) {
    console.warn("Não foi possível carregar o recorde salvo.", error);
    return 0;
  }
}

function saveBestScore() {
  try {
    window.localStorage.setItem("meteors-best-score", String(bestScore));
  } catch (error) {
    console.warn("Não foi possível salvar o recorde.", error);
  }
}

function resizeCanvas() {
  const bounds = canvas.getBoundingClientRect();
  const pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.round(bounds.width * pixelRatio);
  canvas.height = Math.round(bounds.height * pixelRatio);
  context.setTransform(
    canvas.width / GAME_WIDTH,
    0,
    0,
    canvas.height / GAME_HEIGHT,
    0,
    0
  );
}

function updateScoreboard() {
  scoreValue.textContent = String(currentScore);
  bestValue.textContent = String(bestScore);
}

function updateLivesDisplay() {
  const hearts = document.querySelectorAll(".life-heart");
  hearts.forEach((heart, index) => {
    heart.classList.toggle("lost", index >= lives);
  });
  livesCard.setAttribute("aria-label", `${lives} ${lives === 1 ? "vida" : "vidas"}`);
}

function showOverlay(title, message, buttonLabel) {
  overlayTitle.textContent = title;
  overlayMessage.textContent = message;
  playButton.textContent = buttonLabel;
  overlay.hidden = false;
}

function startGame() {
  initializeAudio();
  meteors = [];
  shots = [];
  particles = [];
  shockwaves = [];
  player.x = GAME_WIDTH / 2;
  elapsedTime = 0;
  currentScore = 0;
  bonusPoints = 0;
  lives = 3;
  level = 1;
  destroyedThisLevel = 0;
  invulnerabilityTime = 0;
  phaseMessageTime = 0;
  phaseToast.hidden = true;
  spawnTimer = 0;
  shotCooldown = 0;
  screenShakeTime = 0;
  screenShakeDuration = 0;
  screenShakePower = 0;
  gameState = "running";
  keysPressed.clear();
  overlay.hidden = true;
  overlay.classList.remove("is-paused");
  pauseButton.disabled = false;
  updatePauseButton(false);
  updateScoreboard();
  updateLivesDisplay();
  updatePhaseDisplay();
  canvas.focus();
  lastFrameTime = 0;
  if (!animationFrameId) {
    animationFrameId = window.requestAnimationFrame(gameLoop);
  }
}

function pauseGame() {
  if (gameState !== "running") return;

  gameState = "paused";
  keysPressed.clear();
  lastFrameTime = 0;
  if (animationFrameId) {
    window.cancelAnimationFrame(animationFrameId);
    animationFrameId = 0;
  }
  overlay.classList.add("is-paused");
  showOverlay("JOGO PAUSADO", "A missão está pausada. Retome quando estiver pronto.", "Continuar");
  updatePauseButton(true);
  playButton.focus();
}

function resumeGame() {
  if (gameState !== "paused") return;

  gameState = "running";
  overlay.hidden = true;
  overlay.classList.remove("is-paused");
  keysPressed.clear();
  updatePauseButton(false);
  lastFrameTime = 0;
  animationFrameId = window.requestAnimationFrame(gameLoop);
  canvas.focus();
}

function togglePause() {
  if (gameState === "running") pauseGame();
  else if (gameState === "paused") resumeGame();
}

function endGame() {
  gameState = "over";
  overlay.classList.remove("is-paused");
  pauseButton.disabled = true;
  updatePauseButton(false);
  saveBestScore();
  showOverlay(
    "Fim de jogo",
    `${GAME_NAME}: você marcou ${currentScore} pontos. Tente superar seu recorde!`,
    "Jogar novamente"
  );
  playButton.focus();
}

function winGame() {
  gameState = "won";
  overlay.classList.remove("is-paused");
  pauseButton.disabled = true;
  updatePauseButton(false);
  saveBestScore();
  phaseToast.hidden = true;
  showOverlay(
    "Missão concluída!",
    `${GAME_NAME}: você venceu com ${currentScore} pontos. A galáxia está segura!`,
    "Jogar novamente"
  );
  playButton.focus();
}

function loseLife(x, y) {
  lives = Math.max(0, lives - 1);
  playDamageSound();
  updateLivesDisplay();
  createParticleBurst(x, y, 10, ["#ff668f", "#ffb36b"], 45, 170);
  createShockwave(x, y, 82, "#ff668f", 0.32);
  triggerScreenShake(9, 0.3);

  if (lives === 0) endGame();
}

function fireLaser() {
  playLaserSound();
  shots.push({
    x: player.x,
    y: player.y - 26,
    speed: 660
  });
  shotCooldown = 0.22;
}

function createParticleBurst(x, y, count, colors, minSpeed, maxSpeed) {
  for (let index = 0; index < count; index += 1) {
    const angle = Math.random() * Math.PI * 2;
    const speed = minSpeed + Math.random() * (maxSpeed - minSpeed);
    const lifetime = 0.28 + Math.random() * 0.42;
    particles.push({
      x,
      y,
      velocityX: Math.cos(angle) * speed,
      velocityY: Math.sin(angle) * speed,
      life: lifetime,
      maxLife: lifetime,
      size: Math.random() * 3 + 1.5,
      color: colors[Math.floor(Math.random() * colors.length)]
    });
  }
}

function createShockwave(x, y, maxRadius, color, duration) {
  shockwaves.push({
    x,
    y,
    radius: 2,
    maxRadius,
    color,
    life: duration,
    maxLife: duration
  });
}

function triggerScreenShake(power, duration) {
  screenShakePower = Math.max(screenShakePower, power);
  screenShakeDuration = Math.max(screenShakeDuration, duration);
  screenShakeTime = Math.max(screenShakeTime, duration);
}

function damageMeteor(meteor) {
  meteor.health -= 1;
  meteor.hitFlash = 0.16;
  meteor.crackLevel = meteor.maxHealth - meteor.health;
  createParticleBurst(meteor.x, meteor.y, 6, ["#64f4ff", "#ffffff"], 30, 115);

  if (meteor.health > 0) return false;

  playAsteroidExplosionSound();
  bonusPoints += meteor.points;
  currentScore = Math.floor(elapsedTime * 10) + bonusPoints;
  if (currentScore > bestScore) bestScore = currentScore;
  updateScoreboard();
  completeMeteor();
  createParticleBurst(
    meteor.x,
    meteor.y,
    meteor.isLarge ? 24 : 15,
    ["#ff806f", "#ffc27d", "#64f4ff", "#ffffff"],
    70,
    meteor.isLarge ? 260 : 200
  );
  createShockwave(meteor.x, meteor.y, meteor.isLarge ? 100 : 62, "#ffad70", meteor.isLarge ? 0.42 : 0.3);
  if (meteor.isLarge) triggerScreenShake(7, 0.26);
  return true;
}

function spawnMeteor() {
  const radius = Math.random() * 18 + 15;
  const isLarge = radius >= 26;
  const points = Math.floor(Math.random() * 4) + 8;
  const shape = Array.from({ length: points }, () => Math.random() * 0.28 + 0.82);
  const craters = Array.from({ length: Math.floor(Math.random() * 3) + 3 }, () => ({
    x: (Math.random() - 0.5) * 0.9,
    y: (Math.random() - 0.5) * 0.9,
    radius: Math.random() * 0.12 + 0.055,
    angle: Math.random() * Math.PI
  }));

  meteors.push({
    x: Math.random() * (GAME_WIDTH - radius * 2) + radius,
    y: -radius,
    radius,
    speed: (145 + Math.random() * 125 + elapsedTime * 5) * (1 + (level - 1) * 0.16),
    drift: (Math.random() - 0.5) * 70,
    rotation: Math.random() * Math.PI * 2,
    spin: (Math.random() - 0.5) * 1.8,
    shape,
    isLarge,
    health: isLarge ? 3 : 1,
    maxHealth: isLarge ? 3 : 1,
    points: isLarge ? 30 : 10,
    hitFlash: 0,
    craters,
    crackLevel: 0
  });
}

function update(deltaTime) {
  visualTime += deltaTime;
  for (const layer of starLayers) {
    for (const star of layer.stars) {
      star.y += star.speed * deltaTime;
      if (star.y > GAME_HEIGHT) {
        star.y = 0;
        star.x = Math.random() * GAME_WIDTH;
      }
    }
  }

  updateParticles(deltaTime);
  updateShockwaves(deltaTime);
  screenShakeTime = Math.max(0, screenShakeTime - deltaTime);
  if (screenShakeTime === 0) {
    screenShakePower = 0;
    screenShakeDuration = 0;
  }
  if (gameState !== "running") return;

  elapsedTime += deltaTime;
  currentScore = Math.floor(elapsedTime * 10) + bonusPoints;
  if (currentScore > bestScore) bestScore = currentScore;
  updateScoreboard();

  invulnerabilityTime = Math.max(0, invulnerabilityTime - deltaTime);
  if (phaseMessageTime > 0) {
    phaseMessageTime = Math.max(0, phaseMessageTime - deltaTime);
    if (phaseMessageTime === 0) phaseToast.hidden = true;
  }

  const movingLeft = keysPressed.has("arrowleft") || keysPressed.has("a");
  const movingRight = keysPressed.has("arrowright") || keysPressed.has("d");
  const direction = Number(movingRight) - Number(movingLeft);
  player.x += direction * player.speed * deltaTime;
  player.x = Math.max(30, Math.min(GAME_WIDTH - 30, player.x));

  shotCooldown = Math.max(0, shotCooldown - deltaTime);
  const firing = keysPressed.has("space") || keysPressed.has("arrowup") || keysPressed.has("w");
  if (firing && shotCooldown === 0) fireLaser();

  for (const shot of shots) {
    shot.y -= shot.speed * deltaTime;
  }
  shots = shots.filter((shot) => shot.y > -20);

  const levelDifficulty = 1 + (level - 1) * 0.18;
  const spawnInterval = Math.max(0.22, (0.82 - elapsedTime * 0.012) / levelDifficulty);
  spawnTimer -= deltaTime;
  while (spawnTimer <= 0) {
    spawnMeteor();
    spawnTimer += spawnInterval;
  }

  const remainingMeteors = [];
  for (const meteor of meteors) {
    meteor.y += meteor.speed * deltaTime;
    meteor.x += meteor.drift * deltaTime;
    meteor.rotation += meteor.spin * deltaTime;
    meteor.hitFlash = Math.max(0, meteor.hitFlash - deltaTime);

    const distanceX = meteor.x - player.x;
    const distanceY = meteor.y - player.y;
    const collisionRadius = meteor.radius + player.radius;
    if (distanceX * distanceX + distanceY * distanceY < collisionRadius * collisionRadius) {
      if (invulnerabilityTime === 0) {
        loseLife(meteor.x, meteor.y);
        invulnerabilityTime = 1;
        if (gameState !== "running") return;
      }
      continue;
    }

    const hitShotIndex = shots.findIndex((shot) => {
      const shotX = shot.x - meteor.x;
      const shotY = shot.y - meteor.y;
      return shotX * shotX + shotY * shotY < (meteor.radius + 4) ** 2;
    });
    if (hitShotIndex !== -1) {
      shots.splice(hitShotIndex, 1);
      if (!damageMeteor(meteor)) remainingMeteors.push(meteor);
      if (gameState !== "running") {
        meteors = remainingMeteors;
        return;
      }
      continue;
    }

    if (meteor.y - meteor.radius > GAME_HEIGHT) {
      continue;
    }

    remainingMeteors.push(meteor);
  }

  meteors = remainingMeteors;
}

function updateParticles(deltaTime) {
  for (const particle of particles) {
    particle.x += particle.velocityX * deltaTime;
    particle.y += particle.velocityY * deltaTime;
    particle.velocityY += 75 * deltaTime;
    particle.life -= deltaTime;
  }
  particles = particles.filter((particle) => particle.life > 0);
}

function updateShockwaves(deltaTime) {
  for (const wave of shockwaves) {
    wave.life -= deltaTime;
    wave.radius = wave.maxRadius * (1 - wave.life / wave.maxLife);
  }
  shockwaves = shockwaves.filter((wave) => wave.life > 0);
}

function drawBackground() {
  context.fillStyle = "#050713";
  context.fillRect(-24, -24, GAME_WIDTH + 48, GAME_HEIGHT + 48);

  const nebulae = [
    { x: GAME_WIDTH * 0.08, y: GAME_HEIGHT * 0.18, radius: GAME_WIDTH * 0.41, color: "rgba(31, 65, 145, 0.32)" },
    { x: GAME_WIDTH * 0.76, y: GAME_HEIGHT * 0.36, radius: GAME_WIDTH * 0.38, color: "rgba(91, 43, 139, 0.25)" },
    { x: GAME_WIDTH * 0.41, y: GAME_HEIGHT * 1.03, radius: GAME_WIDTH * 0.35, color: "rgba(20, 91, 135, 0.2)" }
  ];
  for (const cloud of nebulae) {
    const nebula = context.createRadialGradient(
      cloud.x,
      cloud.y,
      0,
      cloud.x,
      cloud.y,
      cloud.radius
    );
    nebula.addColorStop(0, cloud.color);
    nebula.addColorStop(0.52, cloud.color.replace(/[\d.]+\)$/, "0.1)"));
    nebula.addColorStop(1, "rgba(5, 7, 19, 0)");
    context.fillStyle = nebula;
    context.fillRect(-24, -24, GAME_WIDTH + 48, GAME_HEIGHT + 48);
  }

  starLayers.forEach((layer, layerIndex) => {
    for (const star of layer.stars) {
      const twinkle = 0.78 + Math.sin(visualTime * (1.2 + layerIndex) + star.phase) * 0.22;
      context.globalAlpha = star.alpha * twinkle;
      context.fillStyle = layerIndex === 2 ? "#e1f8ff" : "#b9c9f5";
      if (layer.streaks) {
        context.strokeStyle = context.fillStyle;
        context.lineWidth = star.size;
        context.beginPath();
        context.moveTo(star.x, star.y);
        context.lineTo(star.x, star.y - star.size * 3.5);
        context.stroke();
      } else {
        context.fillRect(star.x, star.y, star.size, star.size);
      }
    }
  });
  context.globalAlpha = 1;
}

function drawMeteor(meteor) {
  context.save();
  context.translate(meteor.x, meteor.y);
  context.rotate(meteor.rotation);

  const gradient = context.createRadialGradient(
    -meteor.radius * 0.42,
    -meteor.radius * 0.48,
    1,
    meteor.radius * 0.18,
    meteor.radius * 0.22,
    meteor.radius * 1.35
  );
  gradient.addColorStop(0, "#c8b9a6");
  gradient.addColorStop(0.26, "#817783");
  gradient.addColorStop(0.62, "#4a5061");
  gradient.addColorStop(1, "#1c2435");

  context.beginPath();
  meteor.shape.forEach((scale, index) => {
    const angle = (index / meteor.shape.length) * Math.PI * 2;
    const x = Math.cos(angle) * meteor.radius * scale;
    const y = Math.sin(angle) * meteor.radius * scale;
    if (index === 0) context.moveTo(x, y);
    else context.lineTo(x, y);
  });
  context.closePath();
  context.fillStyle = meteor.hitFlash > 0 ? "#edffff" : gradient;
  context.shadowColor = meteor.hitFlash > 0 ? "#64f4ff" : "rgba(17, 22, 38, 0.95)";
  context.shadowBlur = meteor.hitFlash > 0 ? 30 : 14;
  context.fill();
  context.shadowBlur = 0;
  context.strokeStyle = "rgba(11, 16, 29, 0.95)";
  context.lineWidth = 3;
  context.stroke();

  context.save();
  context.clip();
  for (const crater of meteor.craters) {
    const craterX = crater.x * meteor.radius;
    const craterY = crater.y * meteor.radius;
    const craterRadius = crater.radius * meteor.radius;
    context.beginPath();
    context.ellipse(
      craterX,
      craterY,
      craterRadius * 1.4,
      craterRadius,
      crater.angle,
      0,
      Math.PI * 2
    );
    const craterGradient = context.createRadialGradient(
      craterX - craterRadius * 0.35,
      craterY - craterRadius * 0.4,
      1,
      craterX,
      craterY,
      craterRadius * 1.5
    );
    craterGradient.addColorStop(0, "rgba(20, 24, 37, 0.88)");
    craterGradient.addColorStop(0.72, "rgba(39, 43, 56, 0.9)");
    craterGradient.addColorStop(1, "rgba(176, 157, 145, 0.78)");
    context.fillStyle = craterGradient;
    context.fill();
    context.strokeStyle = "rgba(202, 183, 166, 0.45)";
    context.lineWidth = Math.max(1, meteor.radius * 0.035);
    context.stroke();
  }

  if (meteor.crackLevel > 0) {
    context.strokeStyle = meteor.hitFlash > 0 ? "#fff1bd" : "rgba(255, 116, 55, 0.96)";
    context.shadowColor = "#ff512f";
    context.shadowBlur = 13;
    context.lineWidth = Math.max(1.5, meteor.radius * 0.055);
    context.lineCap = "round";
    context.beginPath();
    context.moveTo(-meteor.radius * 0.12, -meteor.radius * 0.72);
    context.lineTo(-meteor.radius * 0.02, -meteor.radius * 0.18);
    context.lineTo(-meteor.radius * 0.34, meteor.radius * 0.16);
    context.lineTo(-meteor.radius * 0.18, meteor.radius * 0.58);
    if (meteor.crackLevel > 1) {
      context.moveTo(-meteor.radius * 0.02, -meteor.radius * 0.18);
      context.lineTo(meteor.radius * 0.3, meteor.radius * 0.02);
      context.lineTo(meteor.radius * 0.42, meteor.radius * 0.42);
      context.moveTo(-meteor.radius * 0.34, meteor.radius * 0.16);
      context.lineTo(-meteor.radius * 0.66, meteor.radius * 0.03);
    }
    context.stroke();
    context.shadowBlur = 0;
  }
  context.restore();

  context.beginPath();
  meteor.shape.forEach((scale, index) => {
    const angle = (index / meteor.shape.length) * Math.PI * 2;
    const x = Math.cos(angle) * meteor.radius * scale * 0.92;
    const y = Math.sin(angle) * meteor.radius * scale * 0.92;
    if (index === 0) context.moveTo(x, y);
    else context.lineTo(x, y);
  });
  context.closePath();
  context.strokeStyle = "rgba(202, 210, 224, 0.28)";
  context.lineWidth = 1;
  context.stroke();
  context.restore();

  if (meteor.isLarge) {
    const pipSpacing = 9;
    const barWidth = meteor.maxHealth * pipSpacing;
    const startX = meteor.x - barWidth / 2;
    for (let index = 0; index < meteor.maxHealth; index += 1) {
      context.beginPath();
      context.arc(startX + index * pipSpacing + 3, meteor.y - meteor.radius - 8, 2.5, 0, Math.PI * 2);
      context.fillStyle = index < meteor.health ? "#64f4ff" : "rgba(120, 139, 169, 0.45)";
      context.fill();
    }
  }
}

function drawShots() {
  for (const shot of shots) {
    context.save();
    context.strokeStyle = "rgba(57, 234, 255, 0.42)";
    context.lineWidth = 10;
    context.shadowColor = "#4df5ff";
    context.shadowBlur = 24;
    context.beginPath();
    context.moveTo(shot.x, shot.y + 17);
    context.lineTo(shot.x, shot.y - 17);
    context.stroke();
    context.strokeStyle = "#f4ffff";
    context.lineWidth = 2.5;
    context.shadowBlur = 12;
    context.beginPath();
    context.moveTo(shot.x, shot.y + 15);
    context.lineTo(shot.x, shot.y - 18);
    context.stroke();
    context.restore();
  }
}

function drawParticles() {
  for (const particle of particles) {
    context.globalAlpha = Math.max(0, particle.life / particle.maxLife);
    context.strokeStyle = particle.color;
    context.shadowColor = particle.color;
    context.shadowBlur = 10;
    context.lineWidth = particle.size;
    context.beginPath();
    context.moveTo(particle.x, particle.y);
    context.lineTo(
      particle.x - particle.velocityX * 0.035,
      particle.y - particle.velocityY * 0.035
    );
    context.stroke();
  }
  context.globalAlpha = 1;
  context.shadowBlur = 0;
}

function drawShockwaves() {
  for (const wave of shockwaves) {
    const alpha = Math.max(0, wave.life / wave.maxLife);
    context.globalAlpha = alpha;
    context.strokeStyle = wave.color;
    context.lineWidth = 1.5 + alpha * 2.5;
    context.shadowColor = wave.color;
    context.shadowBlur = 14;
    context.beginPath();
    context.arc(wave.x, wave.y, wave.radius, 0, Math.PI * 2);
    context.stroke();
  }
  context.globalAlpha = 1;
  context.shadowBlur = 0;
}

function drawPlayer() {
  context.save();
  context.translate(player.x, player.y);
  const flamePulse = 27 + Math.sin(visualTime * 31) * 7 + Math.sin(visualTime * 17) * 4;

  context.save();
  context.shadowColor = "#ff8a45";
  context.shadowBlur = 18;
  context.beginPath();
  context.moveTo(-8, 15);
  context.quadraticCurveTo(-7, 23, -4, flamePulse);
  context.lineTo(0, flamePulse - 6);
  context.lineTo(4, flamePulse);
  context.quadraticCurveTo(8, 23, 8, 15);
  context.closePath();
  const outerFlame = context.createLinearGradient(0, 15, 0, flamePulse);
  outerFlame.addColorStop(0, "#ffe8a3");
  outerFlame.addColorStop(0.35, "#ff9a4d");
  outerFlame.addColorStop(1, "rgba(255, 58, 89, 0)");
  context.fillStyle = outerFlame;
  context.fill();
  context.beginPath();
  context.moveTo(-3.5, 16);
  context.quadraticCurveTo(-3, 23, 0, flamePulse * 0.72);
  context.quadraticCurveTo(3, 23, 3.5, 16);
  context.closePath();
  context.fillStyle = "rgba(118, 244, 255, 0.9)";
  context.fill();
  context.restore();

  context.shadowColor = "rgba(47, 118, 255, 0.8)";
  context.shadowBlur = 18;
  context.beginPath();
  context.moveTo(-8, -12);
  context.lineTo(-18, -5);
  context.lineTo(-27, 14);
  context.lineTo(-11, 10);
  context.lineTo(-7, 18);
  context.lineTo(7, 18);
  context.lineTo(11, 10);
  context.lineTo(27, 14);
  context.lineTo(18, -5);
  context.lineTo(8, -12);
  context.closePath();
  const wingGradient = context.createLinearGradient(0, -12, 0, 18);
  wingGradient.addColorStop(0, "#718aa8");
  wingGradient.addColorStop(0.45, "#334d74");
  wingGradient.addColorStop(1, "#162a4a");
  context.fillStyle = wingGradient;
  context.fill();
  context.strokeStyle = "#8eeeff";
  context.lineWidth = 1.2;
  context.stroke();

  context.beginPath();
  context.moveTo(0, -31);
  context.lineTo(8, -13);
  context.lineTo(7, 12);
  context.lineTo(4, 20);
  context.lineTo(-4, 20);
  context.lineTo(-7, 12);
  context.lineTo(-8, -13);
  context.closePath();
  const shipGradient = context.createLinearGradient(-8, 0, 8, 0);
  shipGradient.addColorStop(0, "#315073");
  shipGradient.addColorStop(0.22, "#b8d5e7");
  shipGradient.addColorStop(0.5, "#f1fbff");
  shipGradient.addColorStop(0.76, "#7ca4c5");
  shipGradient.addColorStop(1, "#243f65");
  context.fillStyle = shipGradient;
  context.fill();
  context.strokeStyle = "#e0fbff";
  context.lineWidth = 1.4;
  context.stroke();

  context.beginPath();
  context.moveTo(0, -22);
  context.quadraticCurveTo(5.5, -12, 4.5, -4);
  context.lineTo(0, 0);
  context.lineTo(-4.5, -4);
  context.quadraticCurveTo(-5.5, -12, 0, -22);
  context.closePath();
  const canopy = context.createLinearGradient(-4, -18, 5, -2);
  canopy.addColorStop(0, "#efffff");
  canopy.addColorStop(0.28, "#70eaff");
  canopy.addColorStop(0.7, "#2678bc");
  canopy.addColorStop(1, "#142d54");
  context.fillStyle = canopy;
  context.fill();
  context.strokeStyle = "rgba(220, 255, 255, 0.92)";
  context.lineWidth = 1;
  context.stroke();
  context.beginPath();
  context.moveTo(-2, -15);
  context.lineTo(0.5, -9);
  context.strokeStyle = "rgba(255, 255, 255, 0.86)";
  context.lineWidth = 1.2;
  context.stroke();

  context.beginPath();
  context.moveTo(-13, 6);
  context.lineTo(-23, 11);
  context.moveTo(13, 6);
  context.lineTo(23, 11);
  context.strokeStyle = "rgba(164, 222, 255, 0.78)";
  context.lineWidth = 1;
  context.stroke();

  context.shadowBlur = 11;
  context.shadowColor = "#ff5576";
  context.fillStyle = "#ff7089";
  context.beginPath();
  context.arc(-21, 11, 2.2, 0, Math.PI * 2);
  context.fill();
  context.shadowColor = "#69ffcd";
  context.fillStyle = "#69ffcd";
  context.beginPath();
  context.arc(21, 11, 2.2, 0, Math.PI * 2);
  context.fill();

  context.shadowBlur = 0;
  context.strokeStyle = "rgba(31, 58, 89, 0.9)";
  context.lineWidth = 1.5;
  context.beginPath();
  context.moveTo(-4, 13);
  context.lineTo(-4, 18);
  context.moveTo(4, 13);
  context.lineTo(4, 18);
  context.stroke();
  context.restore();
}

function draw() {
  context.save();
  if (screenShakeTime > 0) {
    const decay = screenShakeDuration > 0 ? screenShakeTime / screenShakeDuration : 0;
    const shake = screenShakePower * decay;
    context.translate((Math.random() * 2 - 1) * shake, (Math.random() * 2 - 1) * shake);
  }
  drawBackground();
  drawShockwaves();
  for (const meteor of meteors) drawMeteor(meteor);
  drawShots();
  drawParticles();
  if (gameState === "running" &&
      (invulnerabilityTime === 0 || Math.floor(invulnerabilityTime * 12) % 2 === 0)) {
    drawPlayer();
  }
  context.restore();
}

function gameLoop(timestamp) {
  const deltaTime = lastFrameTime === 0
    ? 0
    : Math.min((timestamp - lastFrameTime) / 1000, 0.05);
  lastFrameTime = timestamp;

  update(deltaTime);
  draw();
  animationFrameId = window.requestAnimationFrame(gameLoop);
}

playButton.addEventListener("click", () => {
  if (gameState === "paused") resumeGame();
  else startGame();
});
pauseButton.addEventListener("click", togglePause);

window.addEventListener("keydown", (event) => {
  const key = event.code === "Space" ? "space" : event.key.toLowerCase();
  if (key === "p" || key === "escape") {
    if (gameState === "running" || gameState === "paused") {
      event.preventDefault();
      togglePause();
    }
    return;
  }
  if (["arrowleft", "arrowright", "arrowup", "a", "d", "w", "space"].includes(key)) {
    event.preventDefault();
    if (gameState === "running") keysPressed.add(key);
  }
});

window.addEventListener("keyup", (event) => {
  const key = event.code === "Space" ? "space" : event.key.toLowerCase();
  keysPressed.delete(key);
});

window.addEventListener("blur", () => keysPressed.clear());
window.addEventListener("resize", resizeCanvas);

showOverlay(
  "Pronto para decolar?",
  "Desvie dos meteoros ou destrua-os. Você tem 3 vidas — sobreviva o máximo que puder.",
  "Iniciar jogo"
);
resizeCanvas();
updateScoreboard();
updateLivesDisplay();
updatePhaseDisplay();
updatePauseButton(false);
pauseButton.disabled = true;
animationFrameId = window.requestAnimationFrame(gameLoop);