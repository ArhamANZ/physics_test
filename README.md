# Physics Engine Lab: Interactive Web Simulations

Welcome to the **Physics Engine Lab**! This repository is a collection of high-fidelity, interactive, and visually stunning 2D physics simulations built using web technologies. From fluid hydrodynamics and soft-body mechanics to optical ray tracing and rigid-body destruction, these projects showcase complex mathematical solvers and rendering techniques in real-time.

All simulations feature **premium glassmorphic control panels**, highly optimized custom loops running at 60 FPS, and rich, responsive dark-themed designs.

---

## 🚀 Projects Overview

| Project | Description | Primary Technologies | Entry Point |
| :--- | :--- | :--- | :--- |
| **Aqueous Stratum** | Multi-phase SPH fluid simulation inside a tilting glass cup with WebGL 2.0 metaball rendering and refraction shading. | HTML5, Vanilla ES6 JS, WebGL 2.0 | [index.html](file:///c:/Users/Arham/Documents/antigravity/physics_test/index.html) |
| **Squishy Soft Body** | Soft-body physics simulation using spring-damper constraints, shape matching, and internal volume pressure forces. | HTML5, Canvas 2D, Vanilla JS | [blob.html](file:///c:/Users/Arham/Documents/antigravity/physics_test/blob.html) |
| **Optica 2D** | Chromatic ray tracer simulating refraction, reflection, dispersion, Beer-Lambert absorption, and volumetric scattering. | HTML5, Canvas 2D, Vanilla JS | [raytracer.html](file:///c:/Users/Arham/Documents/antigravity/physics_test/raytracer.html) |
| **Apex Smash** | Interactive wrecking ball physics and structural destruction with custom shockwave propagation. | Matter.js, Canvas 2D, Vanilla JS | [wrecking_ball.html](file:///c:/Users/Arham/Documents/antigravity/physics_test/wrecking_ball.html) |

---

## 🌊 1. Aqueous Stratum (SPH Fluid Simulation)

A real-time 2D **Smoothed Particle Hydrodynamics (SPH)** fluid simulation showcasing three density-layered, immiscible fluids within a tilting glass cup.

*   **Entry Point**: [index.html](file:///c:/Users/Arham/Documents/antigravity/physics_test/index.html)
*   **Source Files**:
    *   [app.js](file:///c:/Users/Arham/Documents/antigravity/physics_test/app.js) — Main controller, event handling, and timeline sequencer.
    *   [fluid.js](file:///c:/Users/Arham/Documents/antigravity/physics_test/fluid.js) — SPH physics solver and spatial grid lookup.
    *   [renderer.js](file:///c:/Users/Arham/Documents/antigravity/physics_test/renderer.js) — WebGL 2.0 shader manager, metaball rendering, refraction, and cup SDF drawing.
    *   [styles.css](file:///c:/Users/Arham/Documents/antigravity/physics_test/styles.css) — Interface layouts and glassmorphic styling.

### 🧪 Physics & Math Foundation
The simulation solves the **Navier-Stokes equations** for 1,200 particles by approximating fluid properties using SPH kernels.

1.  **Density Approximation**:
    At any particle $i$, density $\rho_i$ is computed from neighbors within a smoothing radius $h$:
    \[\rho_i = \sum_{j} m_j W(r_{ij}, h)\]
    Where $W$ is the smoothing kernel function, and $r_{ij} = \|\mathbf{x}_i - \mathbf{x}_j\|$.

2.  **Equation of State (Stiffness & Pressure)**:
    Pressure $p_i$ is derived using Tait's ideal gas approximation:
    \[p_i = k (\rho_i - \rho_0)\]
    Where $k$ is the fluid stiffness, and $\rho_0$ is the target rest density.

3.  **Force Resolution**:
    *   **Pressure Force**:
        \[\mathbf{f}_i^{\text{pressure}} = -\sum_{j} m_j \frac{p_i + p_j}{2 \rho_j} \nabla W(r_{ij}, h)\]
    *   **Viscosity Force**:
        \[\mathbf{f}_i^{\text{viscosity}} = \mu \sum_{j} m_j \frac{\mathbf{v}_j - \mathbf{v}_i}{\rho_j} \nabla^2 W(r_{ij}, h)\]
    *   **Phase Repulsion**: A custom repulsive force applied between different fluid types (Gold, Teal, Magenta) to enforce immiscibility.

### 🎨 Rendering & Visuals
*   **Metaballs**: Renders particles as fuzzy spheres in WebGL, which are then thresholded in a post-processing pass to draw smooth, cohesive liquid boundaries.
*   **Refraction & SDFs**: Calculates refractive light bending at fluid boundaries and through the container walls using screen-space refraction lookup maps and a signed distance field (SDF) representation of the glass cup.

---

## 🟢 2. Squishy Soft Body Blob Simulator

An interactive sandbox demonstrating 2D soft-body physics. The simulation lets you grab, drag, and throw a squishy, jelly-like blob that reacts dynamically to collisions and gravity.

*   **Entry Point**: [blob.html](file:///c:/Users/Arham/Documents/antigravity/physics_test/blob.html) (Self-contained)

### 🧪 Physics & Math Foundation
The blob is modeled as a closed ring of point-masses (nodes) connected by structural and shear springs, combined with internal gas pressure.

1.  **Spring-Damper Force (Hooke's Law)**:
    For a spring connecting node $i$ and node $j$:
    \[\mathbf{F}_s = -k (\|\mathbf{x}_i - \mathbf{x}_j\| - L_0) \mathbf{\hat{r}}_{ij} - d (\mathbf{v}_i - \mathbf{v}_j) \cdot \mathbf{\hat{r}}_{ij}\]
    Where $k$ is spring stiffness, $L_0$ is rest length, $d$ is the damping coefficient, and $\mathbf{\hat{r}}_{ij}$ is the unit direction vector.

2.  **Internal Volume Pressure**:
    To maintain the blob's shape, an isotropic expansion force is calculated based on the ideal gas law:
    \[P = \frac{P_{\text{base}}}{V}\]
    Where $V$ is the current polygon area of the blob. A pressure force is applied outward along each node's boundary normal, scaled inversely by the blob's total volume.

3.  **Shape Matching constraints**:
    Optional target state restoration constraints are applied to help the blob remember and rebuild its original shape over time.

---

## 🌈 3. Optica 2D (Chromatic Ray Tracing Simulator)

A real-time optical simulator focusing on the geometric physics of light rays passing through lenses, mirrors, and dispersive media.

*   **Entry Point**: [raytracer.html](file:///c:/Users/Arham/Documents/antigravity/physics_test/raytracer.html) (Self-contained)

### 🧪 Physics & Math Foundation
1.  **Ray Refraction (Snell's Law)**:
    When a light ray transition occurs between media of refractive indices $n_1$ and $n_2$:
    \[n_1 \sin \theta_1 = n_2 \sin \theta_2\]

2.  **Chromatic Dispersion**:
    Refractive index varies by wavelength $\lambda$ to create colorful rainbow separations. This uses a Cauchy's equation approximation:
    \[n(\lambda) = n_0 + \frac{B}{\lambda^2}\]
    Where $n_0$ is the base index of refraction, and $B$ is the dispersion coefficient (dispersion constant).

3.  **Beer-Lambert Law (Absorption)**:
    As light travels through absorbing material, its intensity $I$ decays exponentially over distance $x$:
    \[I(x) = I_0 e^{-\alpha x}\]
    Where $\alpha$ is the material's absorption coefficient.

4.  **Volumetric Scattering**:
    Simulates light visibility through dusty/foggy environments by rendering ray segments with glow effects based on the scattering coefficient.

---

## 💥 4. Apex Smash (Wrecking Ball Physics)

A rigid-body physics playground featuring structural destruction mechanics, powered by the **Matter.js** physics engine.

*   **Entry Point**: [wrecking_ball.html](file:///c:/Users/Arham/Documents/antigravity/physics_test/wrecking_ball.html) (Self-contained)

### 🧪 Physics & Math Foundation
1.  **Constraint Solver & Pendulum**:
    Simulates a heavy wrecking ball attached to a rigid cable anchor. The cable behaves like a multi-link constraint rope solving tension equations:
    \[T = m(g\cos\theta + L\dot{\theta}^2)\]

2.  **Collision Impulse Resolution**:
    Rigid body impulses ($\mathbf{J}$) resolve overlap and transfer momentum instantly:
    \[\mathbf{J} = \frac{-(1+e)\mathbf{v}_{\text{rel}} \cdot \mathbf{n}}{\frac{1}{m_1} + \frac{1}{m_2} + \frac{(\mathbf{r}_1 \times \mathbf{n})^2}{I_1} + \frac{(\mathbf{r}_2 \times \mathbf{n})^2}{I_2}}\]
    Where $e$ is restitution, $\mathbf{v}_{\text{rel}}$ is relative velocity, $\mathbf{n}$ is collision normal, $m$ is mass, $I$ is moment of inertia, and $\mathbf{r}$ is collision point offset.

3.  **Structural Breakage & Fragmentation**:
    Rigid joints between structural building blocks break when a collision impulse surpasses a critical force threshold, fragmenting towers dynamically.

---

## 🛠️ How to Run Locally

Since these simulations run entirely in the browser using HTML5, Canvas, and WebGL, they do not require complex backend setups.

### Option A: Local Web Server (Recommended)
Because of browser security policies (CORS) regarding ES6 modules in Aqueous Stratum (`app.js` importing other scripts), opening `index.html` directly from your hard drive (`file://` protocol) might cause a CORS error. It is highly recommended to run a lightweight local server.

1.  **Using VS Code Live Server**:
    *   Open this workspace folder in VS Code.
    *   Click **Go Live** in the bottom status bar.
2.  **Using Python**:
    *   Open a terminal/command prompt in the workspace directory.
    *   Run:
        ```bash
        python -m http.server 8000
        ```
    *   Open your browser and navigate to `http://localhost:8000`.
3.  **Using Node.js (`npx`)**:
    *   Run:
        ```bash
        npx serve .
        ```
    *   Open `http://localhost:3000` or the URL printed in the console.

### Option B: Direct Execution
For `blob.html`, `raytracer.html`, and `wrecking_ball.html`, you can double-click them and open them directly in any modern browser without a local server, as they are fully self-contained.

---

## 🎨 Design & Aesthetic Elements

All projects follow a unified, premium design language:
*   **Color Palette**: Sleek indigo, midnight blues, slate grays, and high-contrast glowing accent colors (cyan, magenta, rose, gold).
*   **Typography**: Using the modern `Outfit` geometric typeface loaded from Google Fonts.
*   **Glassmorphism**: Panels styled using `backdrop-filter: blur(16px)` and thin, semi-transparent borders (`rgba(255, 255, 255, 0.08)`) with dynamic hover states.
*   **Responsive Control Sliders**: Custom-styled range inputs that let users adjust all physical variables (gravity, viscosity, stiffness, ray counts, coefficients) in real-time.
