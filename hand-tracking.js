// ============================================
// ENHANCED HAND TRACKING MODULE v2.0
// Multi-frame validation, adaptive thresholds, Kalman filtering
// ============================================

let hands;
let handDetected = false;
let currentGesture = 'none';
let gestureCallback = null;
let lastDetectionTime = 0;
const DETECTION_INTERVAL = 50; // ~20fps for AI, 60fps for rendering

// ============================================
// ADVANCED GESTURE STATE TRACKING
// ============================================

// Multi-frame confirmation for stability
const CONFIRMATION_FRAMES = 3; // Require gesture to be stable for 3 frames
let gestureHistory = {
    pinch: [],
    pointing: [],
    gun: [],
    openPalm: [],
    fist: [],
    thumbUp: []
};

// Previous states for transition detection
let previousStates = {
    pinch: false,
    fist: false,
    thumbUp: false,
    pointing: false
};

// Gesture confidence tracking
let gestureConfidence = {
    pinch: 0,
    pointing: 0,
    gun: 0,
    openPalm: 0,
    fist: 0,
    thumbUp: 0
};

// ============================================
// KALMAN-LIKE FILTERING FOR POSITION
// ============================================

class KalmanFilter {
    constructor(processNoise = 0.01, measurementNoise = 0.1) {
        this.q = processNoise;  // Process noise
        this.r = measurementNoise;  // Measurement noise
        this.x = 0;  // Estimated value
        this.p = 1;  // Estimation error
        this.k = 0;  // Kalman gain
        this.velocity = 0;
        this.lastMeasurement = 0;
    }

    filter(measurement, adaptiveNoise = null) {
        // Calculate velocity for adaptive filtering
        this.velocity = measurement - this.lastMeasurement;
        this.lastMeasurement = measurement;
        
        // Adaptive noise based on velocity - less filtering when moving fast
        const speed = Math.abs(this.velocity);
        const adaptedR = adaptiveNoise !== null ? adaptiveNoise : 
                         (speed > 50 ? 0.03 : speed > 20 ? 0.06 : this.r);

        // Prediction with velocity
        this.x = this.x + this.velocity * 0.3;
        this.p = this.p + this.q;

        // Update
        this.k = this.p / (this.p + adaptedR);
        this.x = this.x + this.k * (measurement - this.x);
        this.p = (1 - this.k) * this.p;

        return this.x;
    }

    reset(value) {
        this.x = value;
        this.p = 1;
        this.velocity = 0;
        this.lastMeasurement = value;
    }
}

let kalmanX = new KalmanFilter(0.005, 0.08);
let kalmanY = new KalmanFilter(0.005, 0.08);

// Adaptive smoothing based on hand velocity
let lastHandPos = { x: 0, y: 0 };
let handVelocity = 0;

// ============================================
// HAND SIZE NORMALIZATION
// ============================================

let handScale = 1.0;
let handScaleHistory = [];
const HAND_SCALE_SMOOTHING = 10;

function calculateHandScale(landmarks) {
    // Use palm width as reference (distance from wrist to middle finger base)
    const wrist = landmarks[0];
    const middleMcp = landmarks[9];
    const palmWidth = getDistance(wrist, middleMcp);
    
    // Also consider hand length (wrist to middle finger tip)
    const middleTip = landmarks[12];
    const handLength = getDistance(wrist, middleTip);
    
    // Combined scale factor
    const scale = Math.max(palmWidth, handLength * 0.5);
    
    // Smooth the scale over multiple frames
    handScaleHistory.push(scale);
    if (handScaleHistory.length > HAND_SCALE_SMOOTHING) {
        handScaleHistory.shift();
    }
    
    return handScaleHistory.reduce((a, b) => a + b, 0) / handScaleHistory.length;
}

// ============================================
// INITIALIZE HAND TRACKING
// ============================================

async function initHandTracking(onGestureDetected) {
    gestureCallback = onGestureDetected;

    // Reset all state
    resetGestureStates();
    
    // Initialize filters with screen center
    kalmanX.reset(window.innerWidth / 2);
    kalmanY.reset(window.innerHeight / 2);
    lastHandPos = { 
        x: window.innerWidth / 2, 
        y: window.innerHeight / 2 
    };

    const video = document.getElementById('webcam');
    const loadingText = document.getElementById('loadingText');
    const loadingBar = document.getElementById('loadingBar');

    try {
        loadingText.textContent = 'Accessing camera...';
        loadingBar.style.width = '10%';

        // Get camera stream with higher resolution for better accuracy
        const stream = await navigator.mediaDevices.getUserMedia({
            video: {
                width: { ideal: 1280 },
                height: { ideal: 720 },
                facingMode: 'user',
                frameRate: { ideal: 30 }
            }
        });
        video.srcObject = stream;
        await video.play();

        loadingText.textContent = 'Loading AI model...';
        loadingBar.style.width = '30%';

        // Initialize MediaPipe Hands with optimized settings
        hands = new Hands({
            locateFile: (file) => {
                return `https://unpkg.com/@mediapipe/hands@0.4.1646424915/${file}`;
            }
        });

        hands.setOptions({
            maxNumHands: 1,
            modelComplexity: 1,  // Higher complexity for better accuracy
            minDetectionConfidence: 0.7,  // Increased from 0.6
            minTrackingConfidence: 0.6    // Increased from 0.5
        });

        loadingText.textContent = 'Initializing gesture recognition...';
        loadingBar.style.width = '60%';

        hands.onResults(onHandResults);

        // Warm up the model with multiple frames
        loadingText.textContent = 'Warming up AI...';
        loadingBar.style.width = '80%';
        for (let i = 0; i < 3; i++) {
            await hands.send({ image: video });
            await new Promise(resolve => setTimeout(resolve, 100));
        }

        loadingText.textContent = 'Ready!';
        loadingBar.style.width = '100%';

        // Start detection loop
        detectLoop(video);

        // Hide loading overlay
        setTimeout(() => {
            document.getElementById('loadingOverlay').classList.add('hidden');
        }, 500);

        return true;

    } catch (error) {
        console.error('Hand tracking init error:', error);
        loadingText.textContent = `Error: ${error.message}. Please allow camera access and refresh.`;
        loadingBar.style.width = '0%';
        loadingBar.style.background = 'red';
        return false;
    }
}

// ============================================
// DETECTION LOOP
// ============================================

async function detectLoop(video) {
    const detect = async () => {
        const now = Date.now();

        if (now - lastDetectionTime >= DETECTION_INTERVAL) {
            lastDetectionTime = now;

            try {
                await hands.send({ image: video });
            } catch (error) {
                console.warn('Detection error:', error);
            }
        }

        requestAnimationFrame(detect);
    };

    detect();
}

// ============================================
// GEOMETRY UTILITIES - ENHANCED
// ============================================

function getDistance(point1, point2) {
    const dx = point1.x - point2.x;
    const dy = point1.y - point2.y;
    const dz = (point1.z || 0) - (point2.z || 0);
    return Math.sqrt(dx * dx + dy * dy + dz * dz);
}

function getDistance2D(point1, point2) {
    const dx = point1.x - point2.x;
    const dy = point1.y - point2.y;
    return Math.sqrt(dx * dx + dy * dy);
}

// Weighted 3D distance - gives more weight to xy plane
function getWeightedDistance(point1, point2, zWeight = 0.5) {
    const dx = point1.x - point2.x;
    const dy = point1.y - point2.y;
    const dz = ((point1.z || 0) - (point2.z || 0)) * zWeight;
    return Math.sqrt(dx * dx + dy * dy + dz * dz);
}

function getAngle(p1, p2, p3) {
    // Calculate angle at p2 formed by p1-p2-p3
    const v1 = { x: p1.x - p2.x, y: p1.y - p2.y, z: (p1.z || 0) - (p2.z || 0) };
    const v2 = { x: p3.x - p2.x, y: p3.y - p2.y, z: (p3.z || 0) - (p2.z || 0) };
    
    const dot = v1.x * v2.x + v1.y * v2.y + v1.z * v2.z;
    const mag1 = Math.sqrt(v1.x * v1.x + v1.y * v1.y + v1.z * v1.z);
    const mag2 = Math.sqrt(v2.x * v2.x + v2.y * v2.y + v2.z * v2.z);
    
    if (mag1 === 0 || mag2 === 0) return Math.PI;
    
    const cosAngle = Math.max(-1, Math.min(1, dot / (mag1 * mag2)));
    return Math.acos(cosAngle);
}

// Get fingertip velocity for gesture timing
let fingerVelocities = {};
let lastFingerPositions = {};

function getFingerVelocity(fingerId, currentPos) {
    const lastPos = lastFingerPositions[fingerId];
    if (!lastPos) {
        lastFingerPositions[fingerId] = { ...currentPos };
        return 0;
    }
    
    const velocity = getDistance(currentPos, lastPos);
    lastFingerPositions[fingerId] = { ...currentPos };
    return velocity;
}

// ============================================
// IMPROVED FINGER DETECTION - Multi-Method
// ============================================

function isFingerExtended(landmarks, tipIndex, dipIndex, pipIndex, mcpIndex) {
    const tip = landmarks[tipIndex];
    const dip = landmarks[dipIndex];
    const pip = landmarks[pipIndex];
    const mcp = landmarks[mcpIndex];
    const wrist = landmarks[0];
    
    // Method 1: Multi-joint angle analysis (most reliable)
    const tipToPipAngle = getAngle(tip, pip, mcp);
    const pipToMcpAngle = getAngle(pip, mcp, wrist);
    
    // Extended finger has straighter angles (closer to π)
    const angleScore = (tipToPipAngle + pipToMcpAngle) / 2;
    const isExtendedByAngle = angleScore > 2.3; // ~132 degrees average
    
    // Method 2: Vertical position analysis (Y-axis)
    const tipAbovePip = tip.y < pip.y - (0.015 * handScale);
    const pipAboveMcp = pip.y < mcp.y + (0.01 * handScale);
    const isExtendedByPosition = tipAbovePip && pipAboveMcp;
    
    // Method 3: Distance ratio analysis
    const tipToMcpDist = getDistance(tip, mcp);
    const pipToMcpDist = getDistance(pip, mcp);
    const dipToMcpDist = getDistance(dip, mcp);
    
    // Extended finger: tip is far from MCP relative to joint distances
    const extensionRatio = tipToMcpDist / (pipToMcpDist + 0.001);
    const isExtendedByDistance = extensionRatio > 1.5;
    
    // Method 4: Curl detection (fingertip close to palm = curled)
    const tipToPalm = getDistance(tip, landmarks[0]);
    const mcpToPalm = getDistance(mcp, landmarks[0]);
    const isCurled = tipToPalm < mcpToPalm * 0.9;
    
    // Combine methods with voting
    let votes = 0;
    if (isExtendedByAngle) votes++;
    if (isExtendedByPosition) votes++;
    if (isExtendedByDistance) votes++;
    if (!isCurled) votes++;
    
    // Need at least 3 of 4 methods to agree
    return votes >= 3;
}

// Special handling for thumb (different joint structure)
function isThumbExtended(landmarks) {
    const thumbTip = landmarks[4];
    const thumbIp = landmarks[3];
    const thumbMcp = landmarks[2];
    const thumbCmc = landmarks[1];
    const wrist = landmarks[0];
    
    // Thumb extension angle
    const thumbAngle = getAngle(thumbTip, thumbIp, thumbMcp);
    const isExtendedByAngle = thumbAngle > 2.4;
    
    // Thumb should be away from palm
    const thumbToPalm = getDistance(thumbTip, landmarks[9]); // middle MCP
    const thumbAwayFromPalm = thumbToPalm > handScale * 0.3;
    
    // Thumb tip above IP
    const thumbExtendedUp = thumbTip.y < thumbIp.y - (0.02 * handScale);
    
    return (isExtendedByAngle && thumbAwayFromPalm) || 
           (thumbExtendedUp && thumbAwayFromPalm);
}

// ============================================
// GESTURE DETECTION WITH CONFIDENCE SCORING
// ============================================

// Pinch detection state for hysteresis
let pinchState = {
    active: false,
    distanceHistory: [],
    lastTriggerTime: 0
};
const PINCH_COOLDOWN = 250; // ms between pinch triggers

function detectPinch(landmarks) {
    const thumbTip = landmarks[4];
    const thumbIp = landmarks[3];
    const thumbMcp = landmarks[2];
    const indexTip = landmarks[8];
    const indexDip = landmarks[7];
    const indexPip = landmarks[6];
    const indexMcp = landmarks[5];
    
    // Calculate multiple distance metrics for robustness
    const tipDistance3D = getDistance(thumbTip, indexTip);
    const tipDistance2D = getDistance2D(thumbTip, indexTip);
    const thumbToIndexDip = getDistance(thumbTip, indexDip);
    
    // Use best distance (sometimes DIP is closer during pinch)
    const effectiveDistance = Math.min(tipDistance3D, thumbToIndexDip * 1.1);
    const normalizedDistance = effectiveDistance / handScale;
    
    // Track distance history for stability
    pinchState.distanceHistory.push(normalizedDistance);
    if (pinchState.distanceHistory.length > 5) {
        pinchState.distanceHistory.shift();
    }
    const avgDistance = pinchState.distanceHistory.reduce((a, b) => a + b, 0) / pinchState.distanceHistory.length;
    
    // Hysteresis thresholds
    const PINCH_ENGAGE_THRESHOLD = 0.45;  // Tighter to engage
    const PINCH_RELEASE_THRESHOLD = 0.65; // Looser to release
    
    // Check contact with hysteresis
    let inContact;
    if (pinchState.active) {
        inContact = avgDistance < PINCH_RELEASE_THRESHOLD;
    } else {
        inContact = avgDistance < PINCH_ENGAGE_THRESHOLD;
    }
    
    // Index finger should be at least partially extended
    const indexAngle = getAngle(indexTip, indexPip, indexMcp);
    const indexNotFullyCurled = indexAngle > 1.8;
    
    // Thumb moving toward index (check trajectory)
    const thumbVelocity = getFingerVelocity('thumb', thumbTip);
    const thumbAngle = Math.atan2(indexTip.y - thumbTip.y, indexTip.x - thumbTip.x);
    
    // Check other fingers are NOT involved in pinch
    const middleTip = landmarks[12];
    const ringTip = landmarks[16];
    const pinkyTip = landmarks[20];
    
    const thumbToMiddle = getDistance(thumbTip, middleTip);
    const thumbToRing = getDistance(thumbTip, ringTip);
    const thumbClosestToIndex = effectiveDistance < thumbToMiddle * 0.85 && 
                                 effectiveDistance < thumbToRing * 0.85;
    
    // Calculate confidence score
    let confidence = 0;
    if (inContact) confidence += 0.35;
    if (avgDistance < 0.35) confidence += 0.15; // Extra close bonus
    if (indexNotFullyCurled) confidence += 0.2;
    if (thumbClosestToIndex) confidence += 0.3;
    
    gestureConfidence.pinch = confidence;
    
    // Update pinch state
    const wasPinching = pinchState.active;
    pinchState.active = confidence > 0.65;
    
    return pinchState.active;
}

function detectPointing(landmarks) {
    const indexExtended = isFingerExtended(landmarks, 8, 7, 6, 5);
    const middleCurled = !isFingerExtended(landmarks, 12, 11, 10, 9);
    const ringCurled = !isFingerExtended(landmarks, 16, 15, 14, 13);
    const pinkyCurled = !isFingerExtended(landmarks, 20, 19, 18, 17);
    
    // Thumb should not be extended like index
    const thumbTip = landmarks[4];
    const thumbIp = landmarks[3];
    const thumbNotExtendedUp = thumbTip.y > thumbIp.y - (0.03 * handScale);
    
    // Calculate confidence
    let confidence = 0;
    if (indexExtended) confidence += 0.4;
    if (middleCurled) confidence += 0.2;
    if (ringCurled) confidence += 0.2;
    if (pinkyCurled) confidence += 0.2;
    
    gestureConfidence.pointing = confidence;
    
    return confidence > 0.8;
}

function detectThumbUp(landmarks) {
    const thumbTip = landmarks[4];
    const thumbIp = landmarks[3];
    const thumbMcp = landmarks[2];
    const wrist = landmarks[0];
    
    // Thumb must be SIGNIFICANTLY extended upward
    const thumbAngle = getAngle(thumbTip, thumbIp, thumbMcp);
    const thumbExtendedByAngle = thumbAngle > 2.5;
    
    // Thumb tip should be well above IP joint
    const thumbExtendedUp = thumbTip.y < thumbIp.y - (0.05 * handScale);
    
    // Thumb should be above wrist
    const thumbAboveWrist = thumbTip.y < wrist.y - (0.08 * handScale);
    
    // Thumb should be relatively vertical (not horizontal)
    const thumbVertical = Math.abs(thumbTip.x - thumbIp.x) < 0.1;
    
    // Other fingers should be curled
    const indexCurled = !isFingerExtended(landmarks, 8, 7, 6, 5);
    const middleCurled = !isFingerExtended(landmarks, 12, 11, 10, 9);
    const ringCurled = !isFingerExtended(landmarks, 16, 15, 14, 13);
    const pinkyCurled = !isFingerExtended(landmarks, 20, 19, 18, 17);
    
    // Calculate confidence
    let confidence = 0;
    if (thumbExtendedByAngle) confidence += 0.3;
    if (thumbExtendedUp) confidence += 0.2;
    if (thumbAboveWrist) confidence += 0.2;
    if (indexCurled && middleCurled && ringCurled && pinkyCurled) confidence += 0.3;
    
    gestureConfidence.thumbUp = confidence;
    
    return confidence > 0.75;
}

function detectGunGesture(landmarks) {
    const indexExtended = isFingerExtended(landmarks, 8, 7, 6, 5);
    const thumbTip = landmarks[4];
    const thumbIp = landmarks[3];
    const thumbExtended = thumbTip.y < thumbIp.y - (0.02 * handScale);
    
    const middleCurled = !isFingerExtended(landmarks, 12, 11, 10, 9);
    const ringCurled = !isFingerExtended(landmarks, 16, 15, 14, 13);
    const pinkyCurled = !isFingerExtended(landmarks, 20, 19, 18, 17);
    
    // Check angle between thumb and index
    const indexTip = landmarks[8];
    const wrist = landmarks[0];
    
    const thumbAngle = Math.atan2(thumbTip.y - wrist.y, thumbTip.x - wrist.x);
    const indexAngle = Math.atan2(indexTip.y - wrist.y, indexTip.x - wrist.x);
    const angleDiff = Math.abs(thumbAngle - indexAngle);
    
    const goodAngle = angleDiff > 0.4 && angleDiff < 2.7;
    
    // Calculate confidence
    let confidence = 0;
    if (indexExtended) confidence += 0.3;
    if (thumbExtended) confidence += 0.2;
    if (middleCurled && ringCurled && pinkyCurled) confidence += 0.3;
    if (goodAngle) confidence += 0.2;
    
    gestureConfidence.gun = confidence;
    
    return confidence > 0.75;
}

function detectOpenPalm(landmarks) {
    const indexExtended = isFingerExtended(landmarks, 8, 7, 6, 5);
    const middleExtended = isFingerExtended(landmarks, 12, 11, 10, 9);
    const ringExtended = isFingerExtended(landmarks, 16, 15, 14, 13);
    const pinkyExtended = isFingerExtended(landmarks, 20, 19, 18, 17);
    
    // Fingers should be spread apart
    const indexTip = landmarks[8];
    const middleTip = landmarks[12];
    const ringTip = landmarks[16];
    const pinkyTip = landmarks[20];
    
    const fingersSpread = 
        getDistance(indexTip, middleTip) > 0.02 &&
        getDistance(middleTip, ringTip) > 0.02 &&
        getDistance(ringTip, pinkyTip) > 0.02;
    
    // Calculate confidence
    let confidence = 0;
    if (indexExtended) confidence += 0.2;
    if (middleExtended) confidence += 0.2;
    if (ringExtended) confidence += 0.2;
    if (pinkyExtended) confidence += 0.2;
    if (fingersSpread) confidence += 0.2;
    
    gestureConfidence.openPalm = confidence;
    
    return confidence > 0.8;
}

function detectFist(landmarks) {
    const indexCurled = !isFingerExtended(landmarks, 8, 7, 6, 5);
    const middleCurled = !isFingerExtended(landmarks, 12, 11, 10, 9);
    const ringCurled = !isFingerExtended(landmarks, 16, 15, 14, 13);
    const pinkyCurled = !isFingerExtended(landmarks, 20, 19, 18, 17);
    
    // Check if fingertips are close to palm
    const palm = landmarks[0];
    const indexTip = landmarks[8];
    const middleTip = landmarks[12];
    const ringTip = landmarks[16];
    const pinkyTip = landmarks[20];
    
    const avgDistance = (
        getDistance(palm, indexTip) +
        getDistance(palm, middleTip) +
        getDistance(palm, ringTip) +
        getDistance(palm, pinkyTip)
    ) / 4;
    
    const tightFist = avgDistance < 0.15;
    
    // Calculate confidence
    let confidence = 0;
    if (indexCurled) confidence += 0.25;
    if (middleCurled) confidence += 0.25;
    if (ringCurled) confidence += 0.25;
    if (pinkyCurled) confidence += 0.25;
    if (tightFist) confidence += 0.2;
    
    gestureConfidence.fist = Math.min(confidence, 1.0);
    
    return confidence > 0.8;
}

// ============================================
// MULTI-FRAME GESTURE CONFIRMATION - Enhanced
// ============================================

const CONFIRMATION_WINDOW = 5; // Look at last 5 frames
const CONFIRMATION_THRESHOLD = 0.6; // 60% of frames must agree

function confirmGesture(gestureName, currentState, currentConfidence = 1) {
    // Add current state with confidence weighting
    gestureHistory[gestureName].push({
        state: currentState,
        confidence: currentConfidence,
        timestamp: Date.now()
    });
    
    // Keep only recent history (time-based cleanup)
    const now = Date.now();
    gestureHistory[gestureName] = gestureHistory[gestureName].filter(
        entry => now - entry.timestamp < 300 // 300ms window
    );
    
    // Also limit by count
    if (gestureHistory[gestureName].length > CONFIRMATION_WINDOW) {
        gestureHistory[gestureName].shift();
    }
    
    // Not enough data yet
    if (gestureHistory[gestureName].length < 2) {
        return false;
    }
    
    // Weighted voting - recent frames count more
    let weightedSum = 0;
    let totalWeight = 0;
    const entries = gestureHistory[gestureName];
    
    for (let i = 0; i < entries.length; i++) {
        // More recent frames have higher weight
        const recency = (i + 1) / entries.length;
        const weight = recency * entries[i].confidence;
        
        if (entries[i].state) {
            weightedSum += weight;
        }
        totalWeight += weight;
    }
    
    const ratio = weightedSum / totalWeight;
    return ratio >= CONFIRMATION_THRESHOLD;
}

// Detect state transitions (rising edge)
let gestureTransitions = {
    pinch: { lastConfirmed: false, risingEdge: false },
    thumbUp: { lastConfirmed: false, risingEdge: false },
    pointing: { lastConfirmed: false, risingEdge: false },
    fist: { lastConfirmed: false, risingEdge: false }
};

function detectTransition(gestureName, currentConfirmed) {
    const trans = gestureTransitions[gestureName];
    trans.risingEdge = currentConfirmed && !trans.lastConfirmed;
    trans.lastConfirmed = currentConfirmed;
    return trans.risingEdge;
}

function resetGestureStates() {
    previousStates = {
        pinch: false,
        fist: false,
        thumbUp: false,
        pointing: false
    };
    
    gestureHistory = {
        pinch: [],
        pointing: [],
        gun: [],
        openPalm: [],
        fist: [],
        thumbUp: []
    };
    
    gestureConfidence = {
        pinch: 0,
        pointing: 0,
        gun: 0,
        openPalm: 0,
        fist: 0,
        thumbUp: 0
    };
    
    handScaleHistory = [];
}

// ============================================
// PROCESS HAND DETECTION RESULTS
// ============================================

function onHandResults(results) {
    try {
        if (results.multiHandLandmarks && results.multiHandLandmarks.length > 0) {
            const landmarks = results.multiHandLandmarks[0];
            handDetected = true;

            // Calculate and update hand scale for adaptive thresholds
            handScale = calculateHandScale(landmarks);

            // Get raw hand position
            const indexTip = landmarks[8];
            const rawHandX = (1 - indexTip.x) * window.innerWidth;
            const rawHandY = indexTip.y * window.innerHeight;

            // Apply Kalman filtering for smooth, accurate tracking
            const filteredX = kalmanX.filter(rawHandX);
            const filteredY = kalmanY.filter(rawHandY);

            // Calculate velocity for adaptive smoothing
            const dx = filteredX - lastHandPos.x;
            const dy = filteredY - lastHandPos.y;
            handVelocity = Math.sqrt(dx * dx + dy * dy);
            
            lastHandPos.x = filteredX;
            lastHandPos.y = filteredY;

            // Detect gestures with confidence scoring
            const isPinching = detectPinch(landmarks);
            const isPointing = detectPointing(landmarks);
            const isThumbUp = detectThumbUp(landmarks);
            const isGunGesture = detectGunGesture(landmarks);
            const isOpenPalm = detectOpenPalm(landmarks);
            const isFist = detectFist(landmarks);

            // Multi-frame confirmation with confidence
            const confirmedPinch = confirmGesture('pinch', isPinching, gestureConfidence.pinch);
            const confirmedPointing = confirmGesture('pointing', isPointing, gestureConfidence.pointing);
            const confirmedThumbUp = confirmGesture('thumbUp', isThumbUp, gestureConfidence.thumbUp);

            // Detect CLEAN transitions for shooting with cooldown
            let shouldShoot = false;
            let gestureType = 'none';
            const now = Date.now();

            // Pinch to shoot - only on rising edge transition
            const pinchTransition = detectTransition('pinch', confirmedPinch);
            if (pinchTransition && now - pinchState.lastTriggerTime > PINCH_COOLDOWN) {
                if (gestureConfidence.pinch > 0.6) {
                    shouldShoot = true;
                    gestureType = 'pinch';
                    pinchState.lastTriggerTime = now;
                }
            }

            // Pointing + thumb up to shoot - STRICT, requires high confidence
            const thumbTransition = detectTransition('thumbUp', confirmedThumbUp);
            if (confirmedPointing && thumbTransition) {
                // Extra validation: make sure it's not also pinching
                if (!confirmedPinch && gestureConfidence.thumbUp > 0.75 && gestureConfidence.pointing > 0.7) {
                    shouldShoot = true;
                    gestureType = 'thumb_up';
                }
            }

            // Update previous states
            previousStates.pinch = confirmedPinch;
            previousStates.thumbUp = confirmedThumbUp;
            previousStates.pointing = confirmedPointing;
            previousStates.fist = isFist;

            // Create gesture data object
            const gestureData = {
                detected: true,
                position: { x: filteredX, y: filteredY },
                rawPosition: { x: rawHandX, y: rawHandY },
                velocity: handVelocity,
                landmarks: landmarks,
                gestures: {
                    pinch: confirmedPinch,
                    pointing: confirmedPointing,
                    gun: isGunGesture,
                    openPalm: isOpenPalm,
                    fist: isFist,
                    thumbUp: confirmedThumbUp
                },
                confidence: gestureConfidence,
                shouldShoot: shouldShoot,
                gestureType: gestureType,
                isAiming: true,
                handScale: handScale
            };

            // Update debug info
            updateDebugInfo(gestureData);

            // Callback to game
            if (gestureCallback) {
                gestureCallback(gestureData);
            }

        } else {
            handDetected = false;

            // Reset ALL states when hand is lost
            resetGestureStates();
            
            // Reset transition detection
            gestureTransitions = {
                pinch: { lastConfirmed: false, risingEdge: false },
                thumbUp: { lastConfirmed: false, risingEdge: false },
                pointing: { lastConfirmed: false, risingEdge: false },
                fist: { lastConfirmed: false, risingEdge: false }
            };
            
            // Reset pinch state
            pinchState.active = false;
            pinchState.distanceHistory = [];
            
            // Clear finger positions
            lastFingerPositions = {};
            
            // Reset Kalman filters
            kalmanX.reset(window.innerWidth / 2);
            kalmanY.reset(window.innerHeight / 2);

            if (gestureCallback) {
                gestureCallback({
                    detected: false,
                    position: { x: window.innerWidth / 2, y: window.innerHeight / 2 },
                    shouldShoot: false,
                    isAiming: false,
                    gestureType: 'none',
                    confidence: {}
                });
            }
        }

    } catch (error) {
        console.warn('Hand processing error:', error);
    }
}

// ============================================
// DEBUG DISPLAY - Enhanced
// ============================================

function updateDebugInfo(gestureData) {
    const debugEl = document.getElementById('handDebug');
    if (!debugEl) return;

    const g = gestureData.gestures;
    const c = gestureData.confidence;
    
    let debugText = '✓ TRACKING\n';
    debugText += `Vel: ${handVelocity.toFixed(0)} | Scl: ${handScale.toFixed(2)}\n`;
    
    // Show pinch distance for tuning
    if (pinchState.distanceHistory.length > 0) {
        const avgDist = pinchState.distanceHistory.reduce((a, b) => a + b, 0) / pinchState.distanceHistory.length;
        debugText += `Pinch: ${(avgDist * 100).toFixed(0)}% `;
        debugText += pinchState.active ? '👌✓' : '';
        debugText += '\n';
    }

    // Show active gestures
    if (g.pointing) debugText += `👆${(c.pointing * 100).toFixed(0)}% `;
    if (g.thumbUp) debugText += `�${(c.thumbUp * 100).toFixed(0)}% `;
    if (g.openPalm) debugText += `✋${(c.openPalm * 100).toFixed(0)}% `;
    if (g.fist) debugText += `✊${(c.fist * 100).toFixed(0)}%`;
    
    if (g.pointing || g.thumbUp || g.openPalm || g.fist) {
        debugText += '\n';
    }

    if (gestureData.shouldShoot) {
        debugText += `💥 SHOOT! [${gestureData.gestureType}]`;
    }

    debugEl.textContent = debugText.trim();
}

// ============================================
// EXTERNAL API
// ============================================

function getHandState() {
    return {
        detected: handDetected,
        gesture: currentGesture,
        confidence: gestureConfidence
    };
}

// Export for use in other modules
if (typeof module !== 'undefined' && module.exports) {
    module.exports = {
        initHandTracking,
        getHandState
    };
}