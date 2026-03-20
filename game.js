// ============================================
// MAIN GAME MODULE
// Enhanced game mechanics with improved scoring
// ============================================

// Three.js setup
const canvas = document.getElementById('gameCanvas');
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(75, window.innerWidth / window.innerHeight, 0.1, 1000);
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });

renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setClearColor(0x000000, 1);
camera.position.z = 10;

// Lighting
const ambientLight = new THREE.AmbientLight(0x404040, 0.5);
scene.add(ambientLight);

const pointLight = new THREE.PointLight(0x00ffff, 1, 50);
pointLight.position.set(0, 0, 10);
scene.add(pointLight);

// Starfield background
const starsGeometry = new THREE.BufferGeometry();
const starPositions = [];
for (let i = 0; i < 1500; i++) {
    starPositions.push(
        (Math.random() - 0.5) * 100,
        (Math.random() - 0.5) * 100,
        (Math.random() - 0.5) * 50 - 25
    );
}
starsGeometry.setAttribute('position', new THREE.Float32BufferAttribute(starPositions, 3));
const starsMaterial = new THREE.PointsMaterial({ color: 0xffffff, size: 0.15 });
const stars = new THREE.Points(starsGeometry, starsMaterial);
scene.add(stars);

// Laser line
const laserMaterial = new THREE.LineBasicMaterial({
    color: 0xff0000,
    transparent: true,
    opacity: 0.9,
    linewidth: 3
});
const laserGeometry = new THREE.BufferGeometry();
const laserLine = new THREE.Line(laserGeometry, laserMaterial);
laserLine.visible = false;
scene.add(laserLine);

// ============================================
// GAME STATE
// ============================================
const gameState = {
    playing: false,
    score: 0,
    highScore: parseInt(localStorage.getItem('highScore') || '0'),
    combo: 0,
    maxCombo: 0,
    shotsFired: 0,
    shotsHit: 0,
    discsDestroyed: 0,
    lastShotTime: 0,
    shootCooldown: 300, // Reduced for better responsiveness
    handData: null,
    aimPosition: { x: window.innerWidth / 2, y: window.innerHeight / 2 },
    lockedTarget: null,
    comboTimer: null,
    difficulty: 1, // Scales over time
    streak: 0, // Consecutive hits without missing
    perfectShots: 0, // Locked-on target hits
    totalDistance: 0, // For calculating average shot distance
    lives: 3, // Player lives
    maxLives: 3,
    discsMissed: 0, // Track discs that reached center
    speedMultiplier: 1.0, // Speed increases at score milestones
    bombWarningShown: false // Track if bomb warning has been shown
};

const DISC_COUNT = 4;
const COMBO_TIMEOUT = 2000; // 2 seconds to keep combo
const STREAK_BONUS_THRESHOLD = 5; // Every 5 streak = bonus
const SPEED_THRESHOLD = 5000; // Speed increases every 5k points
const discs = [];
const bombs = []; // Bombs array - hitting them = instant game over
const projectiles = [];
const particles = [];

// Audio context
let audioContext;

function initAudio() {
    audioContext = new (window.AudioContext || window.webkitAudioContext)();
}

// ============================================
// SOUND EFFECTS
// ============================================
function playShootSound() {
    if (!audioContext) return;
    const osc = audioContext.createOscillator();
    const gain = audioContext.createGain();
    osc.connect(gain);
    gain.connect(audioContext.destination);
    osc.type = 'square';
    osc.frequency.setValueAtTime(1000, audioContext.currentTime);
    osc.frequency.exponentialRampToValueAtTime(300, audioContext.currentTime + 0.08);
    gain.gain.setValueAtTime(0.2, audioContext.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.01, audioContext.currentTime + 0.08);
    osc.start();
    osc.stop(audioContext.currentTime + 0.08);
}

function playHitSound(pitch = 1) {
    if (!audioContext) return;
    const osc = audioContext.createOscillator();
    const gain = audioContext.createGain();
    osc.connect(gain);
    gain.connect(audioContext.destination);
    osc.type = 'sine';
    osc.frequency.setValueAtTime(600 * pitch, audioContext.currentTime);
    osc.frequency.exponentialRampToValueAtTime(1400 * pitch, audioContext.currentTime + 0.08);
    gain.gain.setValueAtTime(0.25, audioContext.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.01, audioContext.currentTime + 0.2);
    osc.start();
    osc.stop(audioContext.currentTime + 0.2);
}

function playMissSound() {
    if (!audioContext) return;
    const osc = audioContext.createOscillator();
    const gain = audioContext.createGain();
    osc.connect(gain);
    gain.connect(audioContext.destination);
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(120, audioContext.currentTime);
    osc.frequency.exponentialRampToValueAtTime(40, audioContext.currentTime + 0.3);
    gain.gain.setValueAtTime(0.12, audioContext.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.01, audioContext.currentTime + 0.3);
    osc.start();
    osc.stop(audioContext.currentTime + 0.3);
}

function playComboSound() {
    if (!audioContext) return;
    const osc = audioContext.createOscillator();
    const gain = audioContext.createGain();
    osc.connect(gain);
    gain.connect(audioContext.destination);
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(800, audioContext.currentTime);
    osc.frequency.exponentialRampToValueAtTime(1600, audioContext.currentTime + 0.15);
    gain.gain.setValueAtTime(0.3, audioContext.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.01, audioContext.currentTime + 0.15);
    osc.start();
    osc.stop(audioContext.currentTime + 0.15);
}

// ============================================
// DISC CLASS
// ============================================
class Disc {
    constructor(difficulty = 1) {
        // Varied sizes - smaller = harder = more points
        this.radius = 0.25 + Math.random() * 0.6;

        // Expanded neon color palette
        const colors = [
            0x00ffff, // Cyan
            0xff00ff, // Magenta
            0x00ff00, // Green
            0xffff00, // Yellow
            0xff6600, // Orange
            0x6600ff, // Purple
            0xff0099, // Hot pink
            0x00ff99  // Mint
        ];
        this.color = colors[Math.floor(Math.random() * colors.length)];

        // Random disc type for variety
        const discType = Math.random();
        let geometry;

        if (discType < 0.5) {
            // Classic torus
            geometry = new THREE.TorusGeometry(this.radius, 0.1, 16, 32);
        } else if (discType < 0.8) {
            // Ring with more segments
            geometry = new THREE.TorusGeometry(this.radius, 0.08, 8, 48);
        } else {
            // Dodecagon ring
            geometry = new THREE.TorusGeometry(this.radius, 0.12, 3, 12);
        }

        const material = new THREE.MeshStandardMaterial({
            color: this.color,
            emissive: this.color,
            emissiveIntensity: 0.8,
            metalness: 1,
            roughness: 0.05
        });
        this.mesh = new THREE.Mesh(geometry, material);

        // Inner glowing disc
        const innerGeometry = new THREE.CircleGeometry(this.radius * 0.65, 32);
        const innerMaterial = new THREE.MeshBasicMaterial({
            color: this.color,
            transparent: true,
            opacity: 0.4,
            side: THREE.DoubleSide
        });
        this.innerDisc = new THREE.Mesh(innerGeometry, innerMaterial);
        this.mesh.add(this.innerDisc);

        // Outer glow ring 1
        const glowGeometry1 = new THREE.TorusGeometry(this.radius, 0.16, 12, 32);
        const glowMaterial1 = new THREE.MeshBasicMaterial({
            color: this.color,
            transparent: true,
            opacity: 0.25
        });
        this.glow = new THREE.Mesh(glowGeometry1, glowMaterial1);
        this.mesh.add(this.glow);

        // Outer glow ring 2 (larger, more transparent)
        const glowGeometry2 = new THREE.TorusGeometry(this.radius * 1.2, 0.12, 8, 24);
        const glowMaterial2 = new THREE.MeshBasicMaterial({
            color: this.color,
            transparent: true,
            opacity: 0.15
        });
        this.outerGlow = new THREE.Mesh(glowGeometry2, glowMaterial2);
        this.mesh.add(this.outerGlow);

        // Spawn from edges
        this.spawnFromEdge();

        // Velocity toward center with variation
        const toCenter = new THREE.Vector3(-this.mesh.position.x, -this.mesh.position.y, 0);
        toCenter.normalize();
        const speed = (0.015 + Math.random() * 0.025) * difficulty;
        this.velocity = {
            x: toCenter.x * speed + (Math.random() - 0.5) * 0.01,
            y: toCenter.y * speed + (Math.random() - 0.5) * 0.01
        };

        // Rotation
        this.rotationSpeed = {
            x: (Math.random() - 0.5) * 0.08,
            y: (Math.random() - 0.5) * 0.08,
            z: (Math.random() - 0.5) * 0.15
        };

        this.alive = true;

        // REBALANCED: More reasonable base points (10-30 range)
        this.basePoints = Math.round(30 / this.radius);

        scene.add(this.mesh);
    }

    spawnFromEdge() {
        const edge = Math.floor(Math.random() * 4);
        const spread = 8;

        switch (edge) {
            case 0: // Top
                this.mesh.position.set((Math.random() - 0.5) * spread * 2, spread, -2);
                break;
            case 1: // Bottom
                this.mesh.position.set((Math.random() - 0.5) * spread * 2, -spread, -2);
                break;
            case 2: // Left
                this.mesh.position.set(-spread * 1.5, (Math.random() - 0.5) * spread * 2, -2);
                break;
            case 3: // Right
                this.mesh.position.set(spread * 1.5, (Math.random() - 0.5) * spread * 2, -2);
                break;
        }

        this.mesh.position.z += (Math.random() - 0.5) * 3;
    }

    update() {
        this.mesh.position.x += this.velocity.x;
        this.mesh.position.y += this.velocity.y;
        this.mesh.rotation.x += this.rotationSpeed.x;
        this.mesh.rotation.y += this.rotationSpeed.y;
        this.mesh.rotation.z += this.rotationSpeed.z;

        // Pulse effects - more dynamic
        const pulse = 1 + Math.sin(Date.now() * 0.004) * 0.2;
        this.glow.scale.setScalar(pulse);
        this.innerDisc.material.opacity = 0.3 + Math.sin(Date.now() * 0.006) * 0.2;
        this.innerDisc.rotation.z += 0.02;

        // Check if disc reached center - LOSE LIFE!
        const distFromCenter = Math.hypot(this.mesh.position.x, this.mesh.position.y);
        if (distFromCenter < 1.0) {
            this.alive = false;
            this.reachedCenter = true; // Flag for life loss
            return;
        }

        // Wrap around screen edges for infinite gameplay
        const maxX = 12;
        const maxY = 8;

        if (Math.abs(this.mesh.position.x) > maxX) {
            this.mesh.position.x = -Math.sign(this.mesh.position.x) * maxX;
        }
        if (Math.abs(this.mesh.position.y) > maxY) {
            this.mesh.position.y = -Math.sign(this.mesh.position.y) * maxY;
        }

        // Never auto-remove - discs are infinite!
        // Only destroyed by player hits
    }

    destroy() {
        scene.remove(this.mesh);
    }

    getScreenPosition() {
        const vector = this.mesh.position.clone();
        vector.project(camera);
        return {
            x: (vector.x + 1) / 2 * window.innerWidth,
            y: (-vector.y + 1) / 2 * window.innerHeight
        };
    }
}

// ============================================
// BOMB CLASS - INSTANT GAME OVER IF HIT!
// ============================================
class Bomb {
    constructor(speedMultiplier = 1) {
        this.radius = 0.5;
        this.color = 0xff0000;

        // Main group for the bomb
        this.mesh = new THREE.Group();

        // Classic round bomb body (black sphere)
        const bodyGeometry = new THREE.SphereGeometry(this.radius, 16, 16);
        const bodyMaterial = new THREE.MeshStandardMaterial({
            color: 0x1a1a1a, // Dark black
            emissive: 0x330000,
            emissiveIntensity: 0.3,
            metalness: 0.9,
            roughness: 0.2
        });
        this.body = new THREE.Mesh(bodyGeometry, bodyMaterial);
        this.mesh.add(this.body);

        // Fuse stem (cylinder on top)
        const fuseGeometry = new THREE.CylinderGeometry(0.08, 0.1, 0.25, 8);
        const fuseMaterial = new THREE.MeshStandardMaterial({
            color: 0x4a3728, // Brown
            roughness: 0.8
        });
        this.fuse = new THREE.Mesh(fuseGeometry, fuseMaterial);
        this.fuse.position.y = this.radius + 0.1;
        this.mesh.add(this.fuse);

        // Fuse rope (curved line coming out)
        const ropeGeometry = new THREE.CylinderGeometry(0.03, 0.03, 0.2, 6);
        const ropeMaterial = new THREE.MeshBasicMaterial({ color: 0x8b7355 });
        this.rope = new THREE.Mesh(ropeGeometry, ropeMaterial);
        this.rope.position.y = this.radius + 0.3;
        this.rope.rotation.z = 0.4;
        this.mesh.add(this.rope);

        // Spark at end of fuse (glowing ball)
        const sparkGeometry = new THREE.SphereGeometry(0.08, 8, 8);
        const sparkMaterial = new THREE.MeshBasicMaterial({
            color: 0xffff00,
            transparent: true,
            opacity: 1
        });
        this.spark = new THREE.Mesh(sparkGeometry, sparkMaterial);
        this.spark.position.set(0.08, this.radius + 0.4, 0);
        this.mesh.add(this.spark);

        // Spark glow
        const sparkGlowGeometry = new THREE.SphereGeometry(0.15, 8, 8);
        const sparkGlowMaterial = new THREE.MeshBasicMaterial({
            color: 0xff6600,
            transparent: true,
            opacity: 0.5
        });
        this.sparkGlow = new THREE.Mesh(sparkGlowGeometry, sparkGlowMaterial);
        this.spark.add(this.sparkGlow);

        // Danger glow around bomb
        const glowGeometry = new THREE.SphereGeometry(this.radius * 1.4, 16, 16);
        const glowMaterial = new THREE.MeshBasicMaterial({
            color: 0xff0000,
            transparent: true,
            opacity: 0.15
        });
        this.glow = new THREE.Mesh(glowGeometry, glowMaterial);
        this.mesh.add(this.glow);

        // Highlight on bomb body
        const highlightGeometry = new THREE.SphereGeometry(this.radius * 0.2, 8, 8);
        const highlightMaterial = new THREE.MeshBasicMaterial({
            color: 0xffffff,
            transparent: true,
            opacity: 0.3
        });
        this.highlight = new THREE.Mesh(highlightGeometry, highlightMaterial);
        this.highlight.position.set(-0.2, 0.2, 0.3);
        this.mesh.add(this.highlight);

        // Spawn from edges
        this.spawnFromEdge();

        // Velocity toward center
        const toCenter = new THREE.Vector3(-this.mesh.position.x, -this.mesh.position.y, 0);
        toCenter.normalize();
        const speed = (0.018 + Math.random() * 0.015) * speedMultiplier;
        this.velocity = {
            x: toCenter.x * speed,
            y: toCenter.y * speed
        };

        this.rotationSpeed = {
            x: (Math.random() - 0.5) * 0.03,
            y: (Math.random() - 0.5) * 0.03,
            z: (Math.random() - 0.5) * 0.02
        };

        this.alive = true;
        this.isBomb = true;

        scene.add(this.mesh);
    }

    spawnFromEdge() {
        const edge = Math.floor(Math.random() * 4);
        const spread = 8;

        switch (edge) {
            case 0: this.mesh.position.set((Math.random() - 0.5) * spread * 2, spread, -2); break;
            case 1: this.mesh.position.set((Math.random() - 0.5) * spread * 2, -spread, -2); break;
            case 2: this.mesh.position.set(-spread * 1.5, (Math.random() - 0.5) * spread * 2, -2); break;
            case 3: this.mesh.position.set(spread * 1.5, (Math.random() - 0.5) * spread * 2, -2); break;
        }
        this.mesh.position.z += (Math.random() - 0.5) * 2;
    }

    update() {
        this.mesh.position.x += this.velocity.x;
        this.mesh.position.y += this.velocity.y;
        this.mesh.rotation.x += this.rotationSpeed.x;
        this.mesh.rotation.y += this.rotationSpeed.y;
        this.mesh.rotation.z += this.rotationSpeed.z;

        // Pulsing danger glow
        const pulse = 1 + Math.sin(Date.now() * 0.008) * 0.2;
        this.glow.scale.setScalar(pulse);
        this.glow.material.opacity = 0.1 + Math.sin(Date.now() * 0.01) * 0.1;

        // Flickering spark
        const flicker = 0.7 + Math.random() * 0.3;
        this.spark.scale.setScalar(flicker);
        this.sparkGlow.scale.setScalar(1 + Math.sin(Date.now() * 0.02) * 0.5);
        this.spark.material.color.setHex(Math.random() > 0.5 ? 0xffff00 : 0xff6600);

        // Wrap around screen
        const maxX = 12;
        const maxY = 8;
        if (Math.abs(this.mesh.position.x) > maxX) {
            this.mesh.position.x = -Math.sign(this.mesh.position.x) * maxX;
        }
        if (Math.abs(this.mesh.position.y) > maxY) {
            this.mesh.position.y = -Math.sign(this.mesh.position.y) * maxY;
        }
    }

    destroy() {
        scene.remove(this.mesh);
    }

    getScreenPosition() {
        const vector = this.mesh.position.clone();
        vector.project(camera);
        return {
            x: (vector.x + 1) / 2 * window.innerWidth,
            y: (-vector.y + 1) / 2 * window.innerHeight
        };
    }
}

// ============================================
// PROJECTILE CLASS
// ============================================
class Projectile {
    constructor(startX, startY, targetX, targetY, targetZ) {
        const geometry = new THREE.SphereGeometry(0.15, 12, 12);
        const material = new THREE.MeshBasicMaterial({
            color: 0xffff00,
            transparent: true,
            opacity: 1
        });
        this.mesh = new THREE.Mesh(geometry, material);

        // Add glow
        const glowGeometry = new THREE.SphereGeometry(0.25, 12, 12);
        const glowMaterial = new THREE.MeshBasicMaterial({
            color: 0xffff00,
            transparent: true,
            opacity: 0.4
        });

        this.hitTarget = false; // Track if projectile hit anything
        this.glow = new THREE.Mesh(glowGeometry, glowMaterial);
        this.mesh.add(this.glow);

        this.mesh.position.set(startX, startY, 6);

        const direction = new THREE.Vector3(targetX - startX, targetY - startY, targetZ - 6);
        direction.normalize();
        this.velocity = direction.multiplyScalar(0.6);

        this.alive = true;
        this.lifespan = 120;

        scene.add(this.mesh);
    }

    update() {
        this.mesh.position.add(this.velocity);
        this.lifespan--;

        // Pulse glow
        this.glow.scale.setScalar(1 + Math.sin(Date.now() * 0.01) * 0.2);

        if (this.lifespan <= 0 || this.mesh.position.z < -15) {
            this.alive = false;
        }
    }

    destroy() {
        scene.remove(this.mesh);
    }
}

// ============================================
// PARTICLE SYSTEM
// ============================================
class Particle {
    constructor(x, y, z, color) {
        const geometry = new THREE.SphereGeometry(0.08, 6, 6);
        const material = new THREE.MeshBasicMaterial({
            color: color,
            transparent: true,
            opacity: 1
        });
        this.mesh = new THREE.Mesh(geometry, material);
        this.mesh.position.set(x, y, z);

        this.velocity = new THREE.Vector3(
            (Math.random() - 0.5) * 0.4,
            (Math.random() - 0.5) * 0.4,
            (Math.random() - 0.5) * 0.4
        );

        this.lifespan = 60;
        this.alive = true;

        scene.add(this.mesh);
    }

    update() {
        this.mesh.position.add(this.velocity);
        this.velocity.multiplyScalar(0.94);
        this.lifespan--;
        this.mesh.material.opacity = this.lifespan / 60;
        this.mesh.scale.multiplyScalar(0.96);

        if (this.lifespan <= 0) {
            this.alive = false;
        }
    }

    destroy() {
        scene.remove(this.mesh);
    }
}

function createExplosion(x, y, z, color) {
    for (let i = 0; i < 30; i++) {
        particles.push(new Particle(x, y, z, color));
    }
}

// ============================================
// VFX FUNCTIONS
// ============================================
function showVFXText(text, x, y, type = 'hit') {
    const vfx = document.createElement('div');
    vfx.className = `vfx-text vfx-${type}`;
    vfx.textContent = text;
    vfx.style.left = `${x}px`;
    vfx.style.top = `${y}px`;
    document.body.appendChild(vfx);

    setTimeout(() => vfx.remove(), 1200);
}

function showWarning(title, subtitle) {
    const overlay = document.getElementById('warningOverlay');
    const textEl = overlay.querySelector('.warning-text');
    const subtextEl = overlay.querySelector('.warning-subtext');

    textEl.textContent = title;
    subtextEl.textContent = subtitle;

    overlay.classList.remove('hidden');

    // Play sound
    playMissSound();

    // Hide after 3 seconds
    setTimeout(() => {
        overlay.classList.add('hidden');
    }, 3000);
}

// ============================================
// GAME MECHANICS
// ============================================
function spawnDisc() {
    if (discs.length < DISC_COUNT) {
        discs.push(new Disc(gameState.difficulty));
    }
}

function ensureDiscCount() {
    while (discs.length < DISC_COUNT) {
        spawnDisc();
    }
}

function findNearestDisc(screenX, screenY) {
    let nearest = null;
    let minDist = 180; // Magnetic snap radius

    for (const disc of discs) {
        const pos = disc.getScreenPosition();
        const dist = Math.hypot(pos.x - screenX, pos.y - screenY);
        if (dist < minDist) {
            minDist = dist;
            nearest = disc;
        }
    }

    return nearest;
}

function shoot() {
    const now = Date.now();

    // Check cooldown - reduced for better responsiveness
    if (now - gameState.lastShotTime < gameState.shootCooldown) {
        return;
    }

    if (!gameState.playing) return;

    gameState.lastShotTime = now;
    gameState.shotsFired++;

    playShootSound();

    // Get aim position
    const aimX = (gameState.aimPosition.x / window.innerWidth - 0.5) * 15;
    const aimY = -(gameState.aimPosition.y / window.innerHeight - 0.5) * 10;

    // Start from hand position if available - FIX: use gameState.handData
    let startX = aimX;
    let startY = aimY;

    if (gameState.handData && gameState.handData.position) {
        startX = (gameState.handData.position.x / window.innerWidth - 0.5) * 15;
        startY = -(gameState.handData.position.y / window.innerHeight - 0.5) * 10;
    }

    // Auto-aim at locked target
    let targetX = aimX;
    let targetY = aimY;
    let targetZ = 0;

    if (gameState.lockedTarget) {
        targetX = gameState.lockedTarget.mesh.position.x;
        targetY = gameState.lockedTarget.mesh.position.y;
        targetZ = gameState.lockedTarget.mesh.position.z;
    }

    projectiles.push(new Projectile(startX, startY, targetX, targetY, targetZ));

    // Show laser
    const laserPoints = [
        new THREE.Vector3(startX, startY, 6),
        new THREE.Vector3(targetX, targetY, targetZ)
    ];
    laserGeometry.setFromPoints(laserPoints);
    laserLine.visible = true;
    setTimeout(() => laserLine.visible = false, 60);
}

function checkCollisions() {
    for (let i = projectiles.length - 1; i >= 0; i--) {
        const proj = projectiles[i];

        for (let j = discs.length - 1; j >= 0; j--) {
            const disc = discs[j];
            const dist = proj.mesh.position.distanceTo(disc.mesh.position);

            if (dist < disc.radius + 0.25) {
                // HIT!
                const screenPos = disc.getScreenPosition();

                // Increase combo and streak
                gameState.combo++;
                gameState.streak++;
                gameState.shotsHit++;

                if (gameState.combo > gameState.maxCombo) {
                    gameState.maxCombo = gameState.combo;
                }

                // REBALANCED SCORING SYSTEM
                let points = disc.basePoints; // Base points: 10-30 based on size
                let bonusText = '';

                // 1. Distance Bonus - REDUCED to 5pts/meter
                const shotDistance = proj.mesh.position.distanceTo(new THREE.Vector3(
                    (gameState.aimPosition.x / window.innerWidth - 0.5) * 15,
                    -(gameState.aimPosition.y / window.innerHeight - 0.5) * 10,
                    5
                ));
                const distanceBonus = Math.floor(shotDistance * 5);
                points += distanceBonus;
                gameState.totalDistance += shotDistance;

                // 2. Perfect Shot Bonus - REDUCED to 1.5x multiplier
                if (gameState.lockedTarget === disc) {
                    points = Math.floor(points * 1.5);
                    bonusText = '🎯 PERFECT!';
                    gameState.perfectShots++;
                }

                // 3. Combo Multiplier - REDUCED to max 5x
                const comboMultiplier = 1 + Math.min(gameState.combo - 1, 4) * 0.25;
                points = Math.floor(points * comboMultiplier);

                // 4. Streak Bonus - REDUCED to 25 points every 5 hits
                if (gameState.streak > 0 && gameState.streak % STREAK_BONUS_THRESHOLD === 0) {
                    const streakBonus = 25 * (gameState.streak / STREAK_BONUS_THRESHOLD);
                    points += streakBonus;
                    bonusText = `🔥 ${gameState.streak} STREAK!`;
                }

                points = Math.floor(points);
                gameState.score += points;
                gameState.discsDestroyed++;

                // Save high score
                if (gameState.score > gameState.highScore) {
                    gameState.highScore = gameState.score;
                    localStorage.setItem('highScore', gameState.highScore.toString());
                }

                updateUI();

                // Effects
                createExplosion(disc.mesh.position.x, disc.mesh.position.y, disc.mesh.position.z, disc.color);

                // Pitch increases with combo
                playHitSound(1 + gameState.combo * 0.08);

                if (gameState.combo >= 5) {
                    playComboSound();
                }

                // Show points with breakdown
                showVFXText(`+${points}`, screenPos.x, screenPos.y, 'hit');

                // Show bonus text if any
                if (bonusText) {
                    showVFXText(bonusText, screenPos.x, screenPos.y - 50, 'combo');
                }

                // Show combo milestone
                if (gameState.combo % 10 === 0 && gameState.combo > 0) {
                    showVFXText(`${gameState.combo}x COMBO!`, window.innerWidth / 2, window.innerHeight / 2, 'combo');
                }

                // Remove disc and projectile
                disc.destroy();
                discs.splice(j, 1);
                proj.hitTarget = true; // Mark as successful hit
                proj.alive = false;

                // Reset combo timer
                clearTimeout(gameState.comboTimer);
                gameState.comboTimer = setTimeout(() => {
                    gameState.combo = 0;
                    updateUI();
                }, COMBO_TIMEOUT);

                // Spawn replacement
                ensureDiscCount();
                break;
            }
        }

        // Check bomb collisions - INSTANT GAME OVER!
        for (let j = bombs.length - 1; j >= 0; j--) {
            const bomb = bombs[j];
            const dist = proj.mesh.position.distanceTo(bomb.mesh.position);

            if (dist < bomb.radius + 0.3) {
                // HIT A BOMB! GAME OVER!
                const screenPos = bomb.getScreenPosition();

                // Big red explosion
                for (let k = 0; k < 50; k++) {
                    particles.push(new Particle(
                        bomb.mesh.position.x,
                        bomb.mesh.position.y,
                        bomb.mesh.position.z,
                        0xff0000
                    ));
                }

                // Play explosion sound
                playMissSound();

                // Show game over message
                showVFXText('💣 BOOM! GAME OVER!', screenPos.x, screenPos.y, 'miss');

                // Destroy bomb and projectile
                bomb.destroy();
                bombs.splice(j, 1);
                proj.hitTarget = true;
                proj.alive = false;

                // Instant game over
                gameState.lives = 0;
                updateUI();
                setTimeout(() => gameOver(), 500);
                return; // Exit collision check
            }
        }
    }
}

function updateUI() {
    // Lives display
    const livesText = '❤️'.repeat(gameState.lives) + '🖤'.repeat(gameState.maxLives - gameState.lives);
    document.getElementById('score').textContent = `${livesText}  SCORE: ${gameState.score}`;

    document.getElementById('highScore').textContent = `HIGH SCORE: ${gameState.highScore}`;
    document.getElementById('hits').textContent = gameState.shotsHit;

    const accuracy = gameState.shotsFired > 0
        ? Math.round((gameState.shotsHit / gameState.shotsFired) * 100)
        : 0;
    document.getElementById('accuracy').textContent = `${accuracy}%`;

    const comboEl = document.getElementById('combo');
    if (gameState.combo > 1) {
        comboEl.textContent = `COMBO x${Math.min(gameState.combo, 5)}`;
        if (gameState.streak >= STREAK_BONUS_THRESHOLD) {
            comboEl.textContent += ` 🔥 ${gameState.streak}`;
        }
        comboEl.classList.add('active');
    } else {
        comboEl.classList.remove('active');
    }
}

function updateCrosshair() {
    const crosshair = document.getElementById('crosshair');

    // ALWAYS show crosshair when hand is detected
    if (gameState.handData && gameState.handData.detected) {
        crosshair.classList.add('active');

        if (gameState.lockedTarget) {
            // Snap to locked target
            const pos = gameState.lockedTarget.getScreenPosition();
            crosshair.style.left = `${pos.x}px`;
            crosshair.style.top = `${pos.y}px`;
            crosshair.classList.add('locked');
        } else {
            // Follow hand position
            crosshair.style.left = `${gameState.aimPosition.x}px`;
            crosshair.style.top = `${gameState.aimPosition.y}px`;
            crosshair.classList.remove('locked');
        }
    } else {
        crosshair.classList.remove('active', 'locked');
    }
}

function updateGestureStatus() {
    const status = document.getElementById('gestureStatus');

    if (!gameState.handData || !gameState.handData.detected) {
        status.textContent = '🖐️ Show your hand to aim';
        status.className = '';
    } else if (gameState.handData.shouldShoot) {
        status.textContent = '💥 SHOOTING!';
        status.className = 'shooting';
    } else {
        status.textContent = '✅ Aiming! 👌 Pinch or ☝️👍 Thumb up to shoot';
        status.className = 'aiming';
    }
}

// ============================================
// GAME LOOP
// ============================================
function gameLoop() {
    requestAnimationFrame(gameLoop);

    if (!gameState.playing) {
        renderer.render(scene, camera);
        return;
    }

    // Update discs
    for (let i = discs.length - 1; i >= 0; i--) {
        discs[i].update();

        if (!discs[i].alive) {
            // Disc reached center - just destroy it, no life loss
            // Life is only lost when player MISSES a shot
            if (discs[i].reachedCenter) {
                gameState.discsMissed++;
            }

            discs[i].destroy();
            discs.splice(i, 1);
        }
    }

    // Maintain disc count
    ensureDiscCount();

    // Update projectiles - track misses and LOSE LIFE on miss
    for (let i = projectiles.length - 1; i >= 0; i--) {
        projectiles[i].update();
        if (!projectiles[i].alive) {
            // Check if projectile died without hitting anything
            if (!projectiles[i].hitTarget && gameState.playing) {
                // MISSED SHOT = LOSE A LIFE!
                gameState.lives--;
                gameState.combo = 0;
                gameState.streak = 0;

                playMissSound();
                showVFXText('❌ MISS! -1 LIFE', window.innerWidth / 2, window.innerHeight / 2, 'miss');
                updateUI();

                // Check for game over
                if (gameState.lives <= 0) {
                    setTimeout(() => gameOver(), 500);
                }
            }
            projectiles[i].destroy();
            projectiles.splice(i, 1);
        }
    }

    // Update particles
    for (let i = particles.length - 1; i >= 0; i--) {
        particles[i].update();
        if (!particles[i].alive) {
            particles[i].destroy();
            particles.splice(i, 1);
        }
    }

    checkCollisions();

    // Magnetic aim assist
    if (gameState.handData && gameState.handData.detected && gameState.handData.isAiming) {
        gameState.lockedTarget = findNearestDisc(gameState.aimPosition.x, gameState.aimPosition.y);
    } else {
        gameState.lockedTarget = null;
    }

    updateCrosshair();

    // SPEED SCALING - Increase speed every 5k points
    const speedLevel = Math.floor(gameState.score / SPEED_THRESHOLD);
    gameState.speedMultiplier = 1.0 + (speedLevel * 0.15); // +15% speed per 5k

    // Show speed increase notification
    if (speedLevel > 0 && gameState.score % SPEED_THRESHOLD < 50) {
        showVFXText(`⚡ SPEED UP! x${gameState.speedMultiplier.toFixed(1)}`, window.innerWidth / 2, window.innerHeight / 4, 'combo');
    }

    // Apply speed multiplier to difficulty
    gameState.difficulty = (1 + (gameState.discsDestroyed * 0.02)) * gameState.speedMultiplier;

    // Update bombs
    for (let i = bombs.length - 1; i >= 0; i--) {
        bombs[i].update();
    }

    // SPAWN BOMBS - Start spawning after score reaches 1000
    if (gameState.score >= 1000) {
        // Show one-time warning when bombs start appearing
        if (!gameState.bombWarningShown) {
            gameState.bombWarningShown = true;
            showWarning('WARNING', 'AVOID THE BOMBS!');
        }

        if (bombs.length < 2) {
            // Random chance to spawn bomb (increases with score)
            const bombChance = Math.min(0.003 + (gameState.score / 100000), 0.01);
            if (Math.random() < bombChance) {
                bombs.push(new Bomb(gameState.speedMultiplier));
            }
        }
    }

    // Rotate stars
    stars.rotation.z += 0.0002;

    renderer.render(scene, camera);
}

// ============================================
// GESTURE CALLBACK
// ============================================
function onGestureUpdate(gestureData) {
    gameState.handData = gestureData;

    if (gestureData.detected && gestureData.position) {
        gameState.aimPosition.x = gestureData.position.x;
        gameState.aimPosition.y = gestureData.position.y;
    }

    if (gestureData.shouldShoot) {
        shoot(gestureData);
    }

    updateGestureStatus();
}

// ============================================
// GAME CONTROLS
// ============================================
function startGame() {
    gameState.playing = true;
    gameState.score = 0;
    gameState.combo = 0;
    gameState.maxCombo = 0;
    gameState.shotsFired = 0;
    gameState.shotsHit = 0;
    gameState.discsDestroyed = 0;
    gameState.difficulty = 1;
    gameState.streak = 0;
    gameState.perfectShots = 0;
    gameState.totalDistance = 0;
    gameState.lives = 3;
    gameState.discsMissed = 0;
    gameState.speedMultiplier = 1.0; // Reset speed
    gameState.bombWarningShown = false; // Reset warning flag
    gameState.speedMultiplier = 1.0; // Reset speed

    // Clear all objects
    discs.forEach(d => d.destroy());
    discs.length = 0;
    bombs.forEach(b => b.destroy()); // Clear bombs
    bombs.length = 0;
    projectiles.forEach(p => p.destroy());
    projectiles.length = 0;
    particles.forEach(p => p.destroy());
    particles.length = 0;

    // Spawn initial discs
    for (let i = 0; i < DISC_COUNT; i++) {
        spawnDisc();
    }

    updateUI();

    document.getElementById('startScreen').classList.add('hidden');
    document.getElementById('gameOverScreen').classList.remove('active');
}

function gameOver() {
    gameState.playing = false;

    // Show game over screen
    const avgDistance = gameState.shotsHit > 0
        ? (gameState.totalDistance / gameState.shotsHit).toFixed(1)
        : 0;

    const finalStats = document.getElementById('finalStats');
    finalStats.innerHTML = `
        <div class="final-stat">
            <span class="final-stat-label">FINAL SCORE</span>
            <span class="final-stat-value">${gameState.score}</span>
        </div>
        <div class="final-stat">
            <span class="final-stat-label">HIGH SCORE</span>
            <span class="final-stat-value">${gameState.highScore}</span>
        </div>
        <div class="final-stat">
            <span class="final-stat-label">DISCS DESTROYED</span>
            <span class="final-stat-value">${gameState.discsDestroyed}</span>
        </div>
        <div class="final-stat">
            <span class="final-stat-label">DISCS MISSED</span>
            <span class="final-stat-value">${gameState.discsMissed}</span>
        </div>
        <div class="final-stat">
            <span class="final-stat-label">ACCURACY</span>
            <span class="final-stat-value">${Math.round((gameState.shotsHit / gameState.shotsFired) * 100) || 0}%</span>
        </div>
        <div class="final-stat">
            <span class="final-stat-label">MAX COMBO</span>
            <span class="final-stat-value">${gameState.maxCombo}x</span>
        </div>
        <div class="final-stat">
            <span class="final-stat-label">🎯 PERFECT SHOTS</span>
            <span class="final-stat-value">${gameState.perfectShots}</span>
        </div>
        <div class="final-stat">
            <span class="final-stat-label">AVG DISTANCE</span>
            <span class="final-stat-value">${avgDistance}m</span>
        </div>
    `;

    document.getElementById('gameOverScreen').classList.add('active');
}

// ============================================
// EVENT LISTENERS
// ============================================
function setupEventListeners() {
    const startBtn = document.getElementById('startButton');
    const restartBtn = document.getElementById('restartButton');

    if (startBtn) {
        startBtn.addEventListener('click', (e) => {
            e.preventDefault();
            e.stopPropagation();
            console.log('Start button clicked!');
            initAudio();
            startGame();
        });
        // Touch support
        startBtn.addEventListener('touchend', (e) => {
            e.preventDefault();
            initAudio();
            startGame();
        });
    } else {
        console.error('Start button not found!');
    }

    if (restartBtn) {
        restartBtn.addEventListener('click', (e) => {
            e.preventDefault();
            startGame();
        });
        restartBtn.addEventListener('touchend', (e) => {
            e.preventDefault();
            startGame();
        });
    }

    // Window resize
    window.addEventListener('resize', () => {
        camera.aspect = window.innerWidth / window.innerHeight;
        camera.updateProjectionMatrix();
        renderer.setSize(window.innerWidth, window.innerHeight);
    });
}

// ============================================
// INITIALIZATION
// ============================================
async function init() {
    console.log('Initializing game...');
    
    // Setup event listeners first
    setupEventListeners();
    
    // Start game loop
    gameLoop();

    // Initialize hand tracking
    try {
        await initHandTracking(onGestureUpdate);
        console.log('Hand tracking initialized!');
    } catch (error) {
        console.error('Failed to init hand tracking:', error);
    }
}

// Wait for DOM to be ready
if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
} else {
    init();
}
