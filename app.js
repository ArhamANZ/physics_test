// Main Application Controller and Sequencer
import { SPHSystem } from './fluid.js';
import { Renderer } from './renderer.js';

// Global App State
let sphSystem;
let renderer;
let canvas;

const state = {
    // Playback state
    isPlaying: true,
    currentTime: 0.0, // 0.0 to 10.0 seconds
    maxTime: 10.0,
    isManualMode: false,
    
    // Cup physical state
    cupAngle: 0.0,
    cupAngleVel: 0.0,
    cupAngleAcc: 0.0,
    cupCenterX: 0.0,
    cupCenterY: 0.0,
    scale: 1.0,
    
    // Manual tilt targets
    targetManualAngle: 0.0,
    isDraggingCanvas: false,
    dragStartX: 0,
    dragStartAngle: 0,
    
    // Damping spring constants for manual mode
    springStiffness: 120.0,
    springDamping: 12.0,
    
    // Render settings (values set by UI sliders)
    threshold: 0.26,
    refractionStrength: 0.05,
    glassRefractionStrength: 0.03
};

// Analytical definition of the 10-second tilting sequence
// Returns { theta, omega, alpha } (angle, angular velocity, angular acceleration)
function getTimelineState(t) {
    if (t < 1.0) {
        // 0s - 1s: Settle upright
        return { theta: 0.0, omega: 0.0, alpha: 0.0 };
    }
    if (t < 2.5) {
        // 1.0s - 2.5s: Smooth sharp tilt left (to -50 degrees = -0.87 rad)
        const D = 1.5;
        const tau = (t - 1.0) / D;
        const maxAngle = -0.87;
        const theta = maxAngle * (1.0 - Math.cos(tau * Math.PI)) / 2.0;
        const omega = maxAngle * (Math.PI / (2.0 * D)) * Math.sin(tau * Math.PI);
        const alpha = maxAngle * (Math.PI * Math.PI / (2.0 * D * D)) * Math.cos(tau * Math.PI);
        return { theta, omega, alpha };
    }
    if (t < 4.5) {
        // 2.5s - 4.5s: Swing sharply right (from -50 to +50 degrees = +0.87 rad)
        const D = 2.0;
        const tau = (t - 2.5) / D;
        const startAngle = -0.87;
        const range = 1.74;
        const theta = startAngle + range * (1.0 - Math.cos(tau * Math.PI)) / 2.0;
        const omega = range * (Math.PI / (2.0 * D)) * Math.sin(tau * Math.PI);
        const alpha = range * (Math.PI * Math.PI / (2.0 * D * D)) * Math.cos(tau * Math.PI);
        return { theta, omega, alpha };
    }
    if (t < 6.5) {
        // 4.5s - 6.5s: Swing back to upright (0.0 rad)
        const D = 2.0;
        const tau = (t - 4.5) / D;
        const startAngle = 0.87;
        const theta = startAngle * (1.0 + Math.cos(tau * Math.PI)) / 2.0;
        const omega = -startAngle * (Math.PI / (2.0 * D)) * Math.sin(tau * Math.PI);
        const alpha = -startAngle * (Math.PI * Math.PI / (2.0 * D * D)) * Math.cos(tau * Math.PI);
        return { theta, omega, alpha };
    }
    // 6.5s - 10.0s: Fully settled
    return { theta: 0.0, omega: 0.0, alpha: 0.0 };
}

// Initialize Application
function init() {
    canvas = document.getElementById('simulation-canvas');
    
    // Create systems
    sphSystem = new SPHSystem();
    renderer = new Renderer(canvas);
    
    // Set initial layout scale
    resizeLayout();
    window.addEventListener('resize', resizeLayout);
    
    // Setup event listeners
    initUI();
    initInteraction();
    
    // Start loop
    let lastTime = performance.now();
    
    function loop(now) {
        let dt = (now - lastTime) / 1000.0;
        lastTime = now;
        
        // Cap dt to prevent massive jumps when switching tabs
        if (dt > 0.05) dt = 0.016;
        
        update(dt);
        render();
        
        requestAnimationFrame(loop);
    }
    
    requestAnimationFrame(loop);
}

// Update simulation bounds and positioning based on screen size
function resizeLayout() {
    const width = window.innerWidth;
    const height = window.innerHeight;
    
    // Position the cup in the center, slightly lowered to accommodate splashes
    state.cupCenterX = width / 2;
    state.cupCenterY = height / 2 + 55;
    
    // Scale cup size depending on window height (fits nicely)
    const baseHeight = 850;
    state.scale = Math.max(0.65, Math.min(1.2, height / baseHeight));
    
    if (width < 900) {
        // Mobile layout adjustments
        const canvasRect = canvas.getBoundingClientRect();
        state.cupCenterX = canvasRect.width / 2;
        state.cupCenterY = canvasRect.height / 2 + 30;
        state.scale = Math.max(0.5, Math.min(0.8, canvasRect.height / 600));
    }
}

// Handle physics updates and timeline progression
function update(dt) {
    if (!state.isPlaying) {
        // If paused, we still run the spring-damper to align the cup angle 
        // with the sliders/mouse drags in manual mode, but don't run SPH physics.
        if (state.isManualMode) {
            updateCupSpring(dt);
        }
        return;
    }
    
    if (!state.isManualMode) {
        // Auto sequence mode
        state.currentTime += dt;
        
        // Loop back to beginning when timeline is complete
        if (state.currentTime >= state.maxTime) {
            state.currentTime = 0.0;
            sphSystem.initParticles(); // Reset particles for a clean loop
        }
        
        // Retrieve cup parameters from analytical curve
        const curve = getTimelineState(state.currentTime);
        state.cupAngle = curve.theta;
        state.cupAngleVel = curve.omega;
        state.cupAngleAcc = curve.alpha;
        
        // Update timeline slider UI
        const slider = document.getElementById('timeline-slider');
        if (slider) {
            slider.value = Math.floor((state.currentTime / state.maxTime) * 1000);
        }
        updateTimeDisplay();
    } else {
        // Manual mode
        updateCupSpring(dt);
    }
    
    // Step SPH physics
    // Rotate gravity and apply inertial forces inside the solver
    sphSystem.step(dt, state.cupAngle, state.cupAngleVel, state.cupAngleAcc);
}

// Damped spring mass controller for smooth manual cup movement
function updateCupSpring(dt) {
    const diff = state.targetManualAngle - state.cupAngle;
    const accel = state.springStiffness * diff - state.springDamping * state.cupAngleVel;
    
    state.cupAngleAcc = accel;
    state.cupAngleVel += accel * dt;
    state.cupAngle += state.cupAngleVel * dt;
}

// Render WebGL elements
function render() {
    const options = {
        cupCenterX: state.cupCenterX,
        cupCenterY: state.cupCenterY,
        cupAngle: state.cupAngle,
        scale: state.scale,
        threshold: state.threshold,
        refractionStrength: state.refractionStrength,
        glassRefractionStrength: state.glassRefractionStrength
    };
    
    renderer.render(sphSystem, options);
}

// Update time display text
function updateTimeDisplay() {
    const timeDisplay = document.getElementById('timeline-time-val');
    if (timeDisplay) {
        timeDisplay.textContent = state.currentTime.toFixed(2) + 's';
    }
}

// Jump timeline to a specific second
window.setTimelineTime = function(seconds) {
    if (state.isManualMode) {
        // Switch to auto mode when clicking timeline ticks
        setMode(false);
    }
    
    state.currentTime = seconds;
    const curve = getTimelineState(seconds);
    state.cupAngle = curve.theta;
    state.cupAngleVel = 0.0;
    state.cupAngleAcc = 0.0;
    
    // If they jumped to 0, reset particles to flat layers
    if (seconds === 0.0) {
        sphSystem.initParticles();
    }
    
    const slider = document.getElementById('timeline-slider');
    if (slider) {
        slider.value = Math.floor((seconds / state.maxTime) * 1000);
    }
    updateTimeDisplay();
};

// Switch between Auto timeline sequence and Manual control
function setMode(isManual) {
    state.isManualMode = isManual;
    
    const btnAuto = document.getElementById('btn-mode-auto');
    const btnManual = document.getElementById('btn-mode-manual');
    const manualGroup = document.getElementById('manual-tilt-group');
    const timelinePanel = document.querySelector('.timeline-panel');
    
    if (isManual) {
        btnAuto.classList.remove('active');
        btnManual.classList.add('active');
        manualGroup.style.display = 'block';
        timelinePanel.style.opacity = '0.5'; // De-emphasize timeline in manual
        
        // Reset spring variables
        state.targetManualAngle = parseFloat(document.getElementById('slider-manual-tilt').value) * Math.PI / 180.0;
    } else {
        btnAuto.classList.add('active');
        btnManual.classList.remove('active');
        manualGroup.style.display = 'none';
        timelinePanel.style.opacity = '1.0';
    }
}

// Setup User Interface Sliders & Buttons
function initUI() {
    // Mode Toggles
    document.getElementById('btn-mode-auto').addEventListener('click', () => setMode(false));
    document.getElementById('btn-mode-manual').addEventListener('click', () => setMode(true));
    
    // Play / Pause
    const playPauseBtn = document.getElementById('btn-play-pause');
    playPauseBtn.addEventListener('click', () => {
        state.isPlaying = !state.isPlaying;
        playPauseBtn.textContent = state.isPlaying ? 'Pause' : 'Play';
        if (state.isPlaying) {
            playPauseBtn.classList.add('primary');
        } else {
            playPauseBtn.classList.remove('primary');
        }
    });
    
    // Reset
    document.getElementById('btn-reset').addEventListener('click', () => {
        sphSystem.initParticles();
        if (!state.isManualMode) {
            state.currentTime = 0.0;
            updateTimeDisplay();
            const slider = document.getElementById('timeline-slider');
            if (slider) slider.value = 0;
        } else {
            // Re-right cup
            state.cupAngle = 0.0;
            state.cupAngleVel = 0.0;
            state.cupAngleAcc = 0.0;
            state.targetManualAngle = 0.0;
            const slider = document.getElementById('slider-manual-tilt');
            if (slider) slider.value = 0;
            document.getElementById('manual-tilt-val').textContent = '0°';
        }
    });
    
    // Timeline Scrubbing
    const timelineSlider = document.getElementById('timeline-slider');
    timelineSlider.addEventListener('input', (e) => {
        if (state.isManualMode) {
            setMode(false);
        }
        const val = parseInt(e.target.value);
        state.currentTime = (val / 1000) * state.maxTime;
        updateTimeDisplay();
        
        // Match cup rotation instantly when scrubbing
        const curve = getTimelineState(state.currentTime);
        state.cupAngle = curve.theta;
        state.cupAngleVel = 0.0;
        state.cupAngleAcc = 0.0;
    });
    
    // Manual Tilt Slider
    const manualTiltSlider = document.getElementById('slider-manual-tilt');
    manualTiltSlider.addEventListener('input', (e) => {
        const degrees = parseInt(e.target.value);
        document.getElementById('manual-tilt-val').textContent = degrees + '°';
        state.targetManualAngle = degrees * Math.PI / 180.0;
    });

    // Physics parameters sliders
    setupSlider('gravity', (val) => {
        sphSystem.gravity = val;
        return val + " px/s²";
    });
    
    setupSlider('viscosity', (val) => {
        sphSystem.mu = val / 100.0;
        return (val / 100.0).toFixed(2);
    });
    
    setupSlider('separation', (val) => {
        sphSystem.separationStrength = val;
        return val.toFixed(1);
    });
    
    setupSlider('stiffness', (val) => {
        sphSystem.k = val;
        return val.toString();
    });
    
    // Render parameters sliders
    setupSlider('refract', (val) => {
        state.refractionStrength = val / 1000.0;
        return (val / 1000.0).toFixed(3);
    });
    
    setupSlider('glass-refract', (val) => {
        state.glassRefractionStrength = val / 1000.0;
        return (val / 1000.0).toFixed(3);
    });
    
    setupSlider('threshold', (val) => {
        state.threshold = val / 100.0;
        return (val / 100.0).toFixed(2);
    });
}

// Helper to wire up slider inputs to system variables
function setupSlider(id, callback) {
    const slider = document.getElementById('slider-' + id);
    const label = document.getElementById('val-' + id);
    if (slider && label) {
        slider.addEventListener('input', (e) => {
            const val = parseFloat(e.target.value);
            label.textContent = callback(val);
        });
    }
}

// Mouse / Touch Canvas Direct Drag controls to tilt
function initInteraction() {
    canvas.addEventListener('mousedown', (e) => {
        if (!state.isManualMode) {
            setMode(true);
        }
        state.isDraggingCanvas = true;
        state.dragStartX = e.clientX;
        state.dragStartAngle = state.targetManualAngle;
    });
    
    window.addEventListener('mousemove', (e) => {
        if (!state.isDraggingCanvas) return;
        
        const deltaX = e.clientX - state.dragStartX;
        // 1 pixel drag = 0.25 degrees tilt
        const deltaAngle = (deltaX * 0.25) * Math.PI / 180.0;
        let newAngle = state.dragStartAngle + deltaAngle;
        
        // Clamp manual angle to +/- 75 degrees
        const maxRad = 75.0 * Math.PI / 180.0;
        newAngle = Math.max(-maxRad, Math.min(maxRad, newAngle));
        
        state.targetManualAngle = newAngle;
        
        // Update manual slider UI
        const degrees = Math.round(newAngle * 180.0 / Math.PI);
        const slider = document.getElementById('slider-manual-tilt');
        if (slider) slider.value = degrees;
        document.getElementById('manual-tilt-val').textContent = degrees + '°';
    });
    
    window.addEventListener('mouseup', () => {
        state.isDraggingCanvas = false;
    });
    
    // Mobile touch interaction
    canvas.addEventListener('touchstart', (e) => {
        if (e.touches.length === 0) return;
        if (!state.isManualMode) {
            setMode(true);
        }
        state.isDraggingCanvas = true;
        state.dragStartX = e.touches[0].clientX;
        state.dragStartAngle = state.targetManualAngle;
    });
    
    window.addEventListener('touchmove', (e) => {
        if (!state.isDraggingCanvas || e.touches.length === 0) return;
        
        const deltaX = e.touches[0].clientX - state.dragStartX;
        const deltaAngle = (deltaX * 0.3) * Math.PI / 180.0;
        let newAngle = state.dragStartAngle + deltaAngle;
        
        const maxRad = 75.0 * Math.PI / 180.0;
        newAngle = Math.max(-maxRad, Math.min(maxRad, newAngle));
        
        state.targetManualAngle = newAngle;
        
        const degrees = Math.round(newAngle * 180.0 / Math.PI);
        const slider = document.getElementById('slider-manual-tilt');
        if (slider) slider.value = degrees;
        document.getElementById('manual-tilt-val').textContent = degrees + '°';
    });
    
    window.addEventListener('touchend', () => {
        state.isDraggingCanvas = false;
    });
}

// Launch on page load
window.addEventListener('DOMContentLoaded', init);
