// Smoothed Particle Hydrodynamics (SPH) Fluid Physics Solver
// Scaled Formulation for High Numerical Stability and 60fps Performance

export class SPHSystem {
    constructor(h = 16.0) {
        // Simulation parameters
        this.h = h; // Smoothing radius
        this.hSq = h * h;
        this.mass = 1.0;
        this.restDensity = 3.0; // Target rest density
        this.k = 12000.0; // Gas stiffness constant
        this.mu = 4.0; // Viscosity coefficient
        this.gravity = 980.0; // Gravity constant (pixels/s^2)
        this.separationStrength = 150.0; // Phase separation repulsion
        
        // Buoyancy factors for layered density (Magenta, Teal, Gold)
        // Type 0: Magenta (Heavy - sinks)
        // Type 1: Teal (Medium - neutral)
        // Type 2: Gold (Light - floats)
        this.buoyancyFactors = [1.25, 1.0, 0.75];
        
        // Cup dimensions in local coordinates
        this.cupWidth = 280.0;
        this.cupHeight = 380.0;
        this.cupBottomRadius = this.cupWidth / 2.0;
        this.cupBottomY = -120.0; // Semicircle center y
        
        // Boundaries for simulation space
        this.minX = -300.0;
        this.maxX = 300.0;
        this.minY = -300.0;
        this.maxY = 350.0;

        // Spatial grid parameters
        this.cellSize = this.h;
        this.gridWidth = Math.ceil((this.maxX - this.minX) / this.cellSize);
        this.gridHeight = Math.ceil((this.maxY - this.minY) / this.cellSize);
        this.numCells = this.gridWidth * this.gridHeight;
        
        // Spatial grid linked list arrays
        this.gridHead = new Int32Array(this.numCells);
        this.gridNext = null; // Allocated in initParticles
        
        this.initParticles();
    }

    initParticles() {
        const particlesPerLayer = 400;
        this.numParticles = particlesPerLayer * 3;
        
        this.x = new Float32Array(this.numParticles);
        this.y = new Float32Array(this.numParticles);
        this.vx = new Float32Array(this.numParticles);
        this.vy = new Float32Array(this.numParticles);
        this.ax = new Float32Array(this.numParticles);
        this.ay = new Float32Array(this.numParticles);
        this.density = new Float32Array(this.numParticles);
        this.pressure = new Float32Array(this.numParticles);
        this.type = new Int32Array(this.numParticles); // 0: Magenta, 1: Teal, 2: Gold
        
        this.gridNext = new Int32Array(this.numParticles);
        
        let idx = 0;
        const spacingX = 6.8;
        const spacingY = 6.2;
        
        for (let layer = 0; layer < 3; layer++) {
            const numRows = 16;
            const numCols = 25;
            let startY = -230 + layer * 90;
            
            for (let row = 0; row < numRows; row++) {
                const py = startY + row * spacingY;
                for (let col = 0; col < numCols; col++) {
                    if (idx >= (layer + 1) * particlesPerLayer) break;
                    
                    const px = (col - (numCols - 1) / 2) * spacingX + (row % 2 === 0 ? 0.0 : spacingX * 0.5);
                    
                    if (this.isInsideCup(px, py, 10.0)) {
                        this.x[idx] = px;
                        this.y[idx] = py;
                        this.vx[idx] = 0.0;
                        this.vy[idx] = 0.0;
                        this.type[idx] = layer;
                        idx++;
                    }
                }
            }
            
            // Fill remaining particles if they fell outside due to corners
            while (idx < (layer + 1) * particlesPerLayer) {
                const ry = startY + Math.random() * 80;
                const rx = (Math.random() - 0.5) * (this.cupWidth - 25);
                if (this.isInsideCup(rx, ry, 10.0)) {
                    this.x[idx] = rx;
                    this.y[idx] = ry;
                    this.vx[idx] = 0.0;
                    this.vy[idx] = 0.0;
                    this.type[idx] = layer;
                    idx++;
                }
            }
        }
        
        this.numParticles = idx;
    }

    // Check if a point is inside the U-cup boundary with a margin
    isInsideCup(px, py, margin = 0.0) {
        const halfW = this.cupWidth / 2.0 - margin;
        
        if (py > this.cupBottomY) {
            // Rectangular upper part
            return px > -halfW && px < halfW && py < (this.cupHeight / 2.0 - margin);
        } else {
            // Semicircular bottom part
            const dy = py - this.cupBottomY;
            const distSq = px * px + dy * dy;
            const limit = this.cupBottomRadius - margin;
            return distSq < (limit * limit);
        }
    }

    // Build spatial linked list grid for fast neighbor queries
    buildGrid() {
        this.gridHead.fill(-1);
        
        for (let i = 0; i < this.numParticles; i++) {
            const cx = Math.floor((this.x[i] - this.minX) / this.cellSize);
            const cy = Math.floor((this.y[i] - this.minY) / this.cellSize);
            
            // Robust check against out of bounds and NaNs
            if (cx >= 0 && cx < this.gridWidth && cy >= 0 && cy < this.gridHeight) {
                const cellIdx = cx + cy * this.gridWidth;
                this.gridNext[i] = this.gridHead[cellIdx];
                this.gridHead[cellIdx] = i;
            } else {
                this.gridNext[i] = -1;
            }
        }
    }

    // SPH density and pressure updates (Scaled poly6 kernel)
    computeDensityPressure() {
        for (let i = 0; i < this.numParticles; i++) {
            let densitySum = 0.0;
            const px = this.x[i];
            const py = this.y[i];
            
            const cx = Math.floor((px - this.minX) / this.cellSize);
            const cy = Math.floor((py - this.minY) / this.cellSize);
            
            // Loop over 3x3 cells
            for (let dx = -1; dx <= 1; dx++) {
                const ncx = cx + dx;
                // Negated bounds checks strictly filter NaNs and prevent infinite loops
                if (!(ncx >= 0 && ncx < this.gridWidth)) continue;
                for (let dy = -1; dy <= 1; dy++) {
                    const ncy = cy + dy;
                    if (!(ncy >= 0 && ncy < this.gridHeight)) continue;
                    
                    const cellIdx = ncx + ncy * this.gridWidth;
                    let j = this.gridHead[cellIdx];
                    
                    while (j !== -1) {
                        const rx = px - this.x[j];
                        const ry = py - this.y[j];
                        const distSq = rx * rx + ry * ry;
                        
                        if (distSq < this.hSq) {
                            // Scaled poly6 kernel: (1.0 - r^2/h^2)^3
                            densitySum += Math.pow(1.0 - distSq / this.hSq, 3.0);
                        }
                        j = this.gridNext[j];
                    }
                }
            }
            
            this.density[i] = densitySum;
            // State equation: Ideal gas law. Clamped to 0 to prevent clumping.
            this.pressure[i] = Math.max(0.0, this.k * (densitySum - this.restDensity));
        }
    }

    // SPH forces calculations, including buoyancy, phase separation, and inertial forces
    computeForces(theta, omega, alpha) {
        // Gravity components in local cup coordinates
        const gX = -this.gravity * Math.sin(theta);
        const gY = -this.gravity * Math.cos(theta);
        
        const omegaSq = omega * omega;
        
        for (let i = 0; i < this.numParticles; i++) {
            let fx = 0.0;
            let fy = 0.0;
            
            const px = this.x[i];
            const py = this.y[i];
            const pvx = this.vx[i];
            const pvy = this.vy[i];
            
            // Defensive density clamping to prevent divide-by-zero
            const pDensity = Math.max(0.5, this.density[i]);
            const pPressure = this.pressure[i];
            const pType = this.type[i];
            
            const cx = Math.floor((px - this.minX) / this.cellSize);
            const cy = Math.floor((py - this.minY) / this.cellSize);
            
            // SPH interaction forces
            for (let dx = -1; dx <= 1; dx++) {
                const ncx = cx + dx;
                if (!(ncx >= 0 && ncx < this.gridWidth)) continue;
                for (let dy = -1; dy <= 1; dy++) {
                    const ncy = cy + dy;
                    if (!(ncy >= 0 && ncy < this.gridHeight)) continue;
                    
                    const cellIdx = ncx + ncy * this.gridWidth;
                    let j = this.gridHead[cellIdx];
                    
                    while (j !== -1) {
                        if (i === j) {
                            j = this.gridNext[j];
                            continue;
                        }
                        
                        const rx = px - this.x[j];
                        const ry = py - this.y[j];
                        const distSq = rx * rx + ry * ry;
                        
                        if (distSq < this.hSq && distSq > 0.0001) {
                            const dist = Math.sqrt(distSq);
                            const ratio = dist / this.h;
                            
                            // Defensive clamping for neighbor density
                            const densityJ = Math.max(0.5, this.density[j]);
                            
                            // 1. Pressure Force (scaled spiky gradient: (1.0 - r/h)^2)
                            // Note: Minus sign because pressure pushes away from high pressure
                            const pForceMag = -(pPressure + this.pressure[j]) / (2.0 * densityJ) * 
                                              Math.pow(1.0 - ratio, 2.0);
                            fx -= pForceMag * (rx / dist);
                            fy -= pForceMag * (ry / dist);
                            
                            // 2. Viscosity Force (scaled laplacian: 1.0 - r/h)
                            const vForceMag = this.mu * (1.0 - ratio) / densityJ;
                            fx += vForceMag * (this.vx[j] - pvx);
                            fy += vForceMag * (this.vy[j] - pvy);
                            
                            // 3. Immiscibility/Phase Separation Force
                            if (pType !== this.type[j]) {
                                const sepForceMag = this.separationStrength * Math.pow(1.0 - ratio, 2.0);
                                fx += sepForceMag * (rx / dist);
                                fy += sepForceMag * (ry / dist);
                            }
                        }
                        j = this.gridNext[j];
                    }
                }
            }
            
            // 4. Buoyancy/Gravity Force
            const bFactor = this.buoyancyFactors[pType];
            fx += gX * bFactor * pDensity;
            fy += gY * bFactor * pDensity;
            
            // 5. Rotational Inertial Forces
            // - Centrifugal: omega^2 * r
            fx += omegaSq * px * pDensity;
            fy += omegaSq * py * pDensity;
            
            // - Euler force: -alpha x r = alpha * (y, -x)
            fx += alpha * py * pDensity;
            fy -= alpha * px * pDensity;
            
            // - Coriolis force: -2 * omega x v = 2 * omega * (vy, -vx)
            fx += 2.0 * omega * pvy * pDensity;
            fy -= 2.0 * omega * pvx * pDensity;
            
            // Convert force to acceleration (a = F / m = F / density)
            this.ax[i] = fx / pDensity;
            this.ay[i] = fy / pDensity;
        }
    }

    // Step physics forward in time
    integrate(dt) {
        for (let i = 0; i < this.numParticles; i++) {
            // Symplectic Euler integration
            this.vx[i] += this.ax[i] * dt;
            this.vy[i] += this.ay[i] * dt;
            
            // Clamp speed to prevent numerical blowup
            const speedSq = this.vx[i] * this.vx[i] + this.vy[i] * this.vy[i];
            const maxSpeed = 750.0; // pixels per second
            if (speedSq > maxSpeed * maxSpeed) {
                const speed = Math.sqrt(speedSq);
                this.vx[i] = (this.vx[i] / speed) * maxSpeed;
                this.vy[i] = (this.vy[i] / speed) * maxSpeed;
            }
            
            this.x[i] += this.vx[i] * dt;
            this.y[i] += this.vy[i] * dt;
        }
    }

    // Particle-cup boundary collisions
    handleCollisions() {
        const radius = 2.0; // Collision skin radius for particles
        const halfW = this.cupWidth / 2.0;
        const topY = this.cupBottomY + this.cupHeight; // Aligns with top rim of cup
        const bottomY = this.cupBottomY;
        const bottomR = this.cupBottomRadius;
        
        const restitution = 0.15; // Bounce coefficient
        const friction = 0.05; // Sliding friction
        
        for (let i = 0; i < this.numParticles; i++) {
            let px = this.x[i];
            let py = this.y[i];
            let pvx = this.vx[i];
            let pvy = this.vy[i];
            
            let collided = false;
            let nx = 0.0;
            let ny = 0.0;
            let depth = 0.0;
            
            // 1. Semicircular bottom collision (y <= bottomY)
            if (py <= bottomY) {
                const distToCenter = Math.sqrt(px * px + (py - bottomY) * (py - bottomY));
                const limit = bottomR - radius;
                if (distToCenter > limit) {
                    collided = true;
                    nx = -px / (distToCenter || 1);
                    ny = -(py - bottomY) / (distToCenter || 1);
                    depth = distToCenter - limit;
                }
            } 
            // 2. Straight wall collision (y > bottomY)
            else {
                // Left Wall
                if (px < -halfW + radius) {
                    collided = true;
                    nx = 1.0;
                    ny = 0.0;
                    depth = -halfW + radius - px;
                } 
                // Right Wall
                else if (px > halfW - radius) {
                    collided = true;
                    nx = -1.0;
                    ny = 0.0;
                    depth = px - (halfW - radius);
                }
            }
            
            // 3. Top boundary safety lid (prevents particles from flying off the screen)
            const lidY = topY + 20.0;
            if (py > lidY - radius) {
                collided = true;
                nx = 0.0;
                ny = -1.0;
                depth = py - (lidY - radius);
            }
            
            // Resolve collision
            if (collided) {
                px += nx * depth;
                
                const vn = pvx * nx + pvy * ny;
                
                if (vn < 0) {
                    const vnx = vn * nx;
                    const vny = vn * ny;
                    const vtx = pvx - vnx;
                    const vty = pvy - vny;
                    
                    pvx = vtx * (1.0 - friction) - vnx * restitution;
                    pvy = vty * (1.0 - friction) - vny * restitution;
                }
            }
            
            // Hard bounding box clamp to prevent any particle from ever escaping the simulation grid
            const margin = 10.0;
            if (px < this.minX + margin) {
                px = this.minX + margin;
                pvx = 0.0;
            } else if (px > this.maxX - margin) {
                px = this.maxX - margin;
                pvx = 0.0;
            }
            
            if (py < this.minY + margin) {
                py = this.minY + margin;
                pvy = 0.0;
            } else if (py > this.maxY - margin) {
                py = this.maxY - margin;
                pvy = 0.0;
            }
            
            this.x[i] = px;
            this.y[i] = py;
            this.vx[i] = pvx;
            this.vy[i] = pvy;
        }
    }

    // Step physics forward in time
    step(dt, theta, omega, alpha) {
        // Run physics at multiple substeps for high numerical stability
        const numSubsteps = 3;
        const subDt = dt / numSubsteps;
        
        for (let step = 0; step < numSubsteps; step++) {
            this.buildGrid();
            this.computeDensityPressure();
            this.computeForces(theta, omega, alpha);
            this.integrate(subDt);
            this.handleCollisions();
        }
    }
}
