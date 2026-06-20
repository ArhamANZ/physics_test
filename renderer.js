// WebGL 2.0 Renderer for Fluid Metaballs and Glass Cup SDF

const PARTICLE_VS = `#version 300 es
in vec2 a_Position;
in int a_Type;

uniform vec2 u_Resolution;
uniform vec2 u_CupCenter;
uniform float u_CupAngle;
uniform float u_Scale;
uniform float u_PointSize;

out vec3 v_ColorWeight;

void main() {
    // Transform particle position from cup local space to screen space
    float cosA = cos(u_CupAngle);
    float sinA = sin(u_CupAngle);
    
    // Rotate local particle position by cup angle
    vec2 screenPos = vec2(
        a_Position.x * cosA - a_Position.y * sinA,
        a_Position.x * sinA + a_Position.y * cosA
    );
    
    // Offset by cup center in screen space
    screenPos += u_CupCenter;
    
    // Convert screen space (pixels, (0,0) top-left) to NDC (-1 to 1)
    vec2 ndc = (screenPos / u_Resolution) * 2.0 - vec2(1.0);
    // Flip Y because WebGL Y is up, screen Y is down
    gl_Position = vec4(ndc.x, -ndc.y, 0.0, 1.0);
    
    gl_PointSize = u_PointSize * u_Scale;
    
    // Set color weight based on particle type
    if (a_Type == 0) {
        v_ColorWeight = vec3(1.0, 0.0, 0.0); // Magenta (Red channel)
    } else if (a_Type == 1) {
        v_ColorWeight = vec3(0.0, 1.0, 0.0); // Teal (Green channel)
    } else {
        v_ColorWeight = vec3(0.0, 0.0, 1.0); // Gold (Blue channel)
    }
}
`;

const PARTICLE_FS = `#version 300 es
precision highp float;

in vec3 v_ColorWeight;
out vec4 fragColor;

void main() {
    // Calculate radial distance from point sprite center (0 to 1)
    vec2 p = gl_PointCoord - vec2(0.5);
    float rSq = dot(p, p) * 4.0;
    
    if (rSq > 1.0) {
        discard;
    }
    
    // Smooth kernel: (1 - r^2)^3
    float density = pow(1.0 - rSq, 3.0);
    
    // Scale intensity
    float intensity = density * 0.12;
    
    fragColor = vec4(v_ColorWeight * intensity, intensity);
}
`;

const SCREEN_VS = `#version 300 es
in vec2 a_Position;
out vec2 v_TexCoord;

void main() {
    v_TexCoord = a_Position * 0.5 + vec2(0.5);
    gl_Position = vec4(a_Position, 0.0, 1.0);
}
`;

const SCREEN_FS = `#version 300 es
precision highp float;

in vec2 v_TexCoord;
out vec4 fragColor;

uniform sampler2D u_DensityTexture;
uniform vec2 u_Resolution;

// Cup parameters
uniform vec2 u_CupCenter; // In screen pixel coordinates
uniform float u_CupAngle; // In radians
uniform float u_CupWidth;
uniform float u_CupHeight;
uniform float u_CupThickness;
uniform float u_CupBottomY; // local center of bottom semicircle

// Rendering options
uniform float u_Threshold;
uniform float u_RefractionStrength;
uniform float u_GlassRefractionStrength;

// Colors
const vec3 COLOR_MAGENTA = vec3(0.95, 0.05, 0.55);
const vec3 COLOR_TEAL = vec3(0.0, 0.8, 0.75);
const vec3 COLOR_GOLD = vec3(1.0, 0.72, 0.1);

// Procedural background function (with grid)
vec3 getBackground(vec2 uv) {
    vec2 pixel = uv * u_Resolution;
    
    // Dark radial gradient
    vec2 center = uv - vec2(0.5);
    float d = length(center);
    vec3 color = mix(vec3(0.06, 0.06, 0.11), vec3(0.015, 0.015, 0.025), smoothstep(0.2, 0.9, d));
    
    // Ambient colored glow
    color += vec3(0.03, 0.04, 0.06) * (1.0 - d);
    
    // Draw a sharp grid (distorts beautifully under refraction)
    // Scale grid based on aspect ratio
    float aspect = u_Resolution.x / u_Resolution.y;
    vec2 gridUV = uv * vec2(16.0 * aspect, 16.0);
    
    // Grid line calculation
    vec2 grid = abs(fract(gridUV - 0.5) - 0.5);
    vec2 gridDeriv = fwidth(gridUV);
    vec2 gridLines = smoothstep(0.03, 0.0, grid);
    float line = max(gridLines.x, gridLines.y);
    
    vec3 gridColor = vec3(0.07, 0.09, 0.15) * (1.0 - smoothstep(0.5, 0.9, d));
    color = mix(color, color + gridColor, line * 0.4);
    
    return color;
}

// 2D Signed Distance Function for the glass cup
float sdCup(vec2 p) {
    float r_out = u_CupWidth / 2.0;
    float thickness = u_CupThickness;
    float center_r = r_out - thickness / 2.0;
    
    float u_CupTopY = u_CupBottomY + u_CupHeight;
    
    if (p.y < u_CupBottomY) {
        // Semicircular bottom
        float dist_to_center = length(p - vec2(0.0, u_CupBottomY));
        return abs(dist_to_center - center_r) - thickness / 2.0;
    } else if (p.y > u_CupTopY) {
        // Rounded top rims
        float dx = abs(p.x) - center_r;
        float dy = p.y - u_CupTopY;
        return length(vec2(dx, dy)) - thickness / 2.0;
    } else {
        // Vertical walls
        return abs(abs(p.x) - center_r) - thickness / 2.0;
    }
}

// Helper to calculate normal inside the cup (for fluid collision rendering or highlights)
vec2 getCupNormal(vec2 p) {
    vec2 eps = vec2(0.5, 0.0);
    float dX = sdCup(p + eps.xy) - sdCup(p - eps.xy);
    float dY = sdCup(p + eps.yx) - sdCup(p - eps.yx);
    return normalize(vec2(dX, dY));
}

// Helper to get total density from texture
float getDensityVal(vec2 uv) {
    vec4 tex = texture(u_DensityTexture, uv);
    return tex.r + tex.g + tex.b; // Sum of density channels
}

// Compute density gradient for normal calculation
vec2 getDensityGradient(vec2 uv) {
    vec2 eps = 1.2 / u_Resolution; // Texture pixel spacing
    float dL = getDensityVal(uv - vec2(eps.x, 0.0));
    float dR = getDensityVal(uv + vec2(eps.x, 0.0));
    float dD = getDensityVal(uv - vec2(0.0, eps.y));
    float dU = getDensityVal(uv + vec2(0.0, eps.y));
    return vec2(dR - dL, dU - dD);
}

void main() {
    vec2 screenP = v_TexCoord * u_Resolution;
    
    // 1. Transform screen coordinates to cup local coordinates
    float cosA = cos(-u_CupAngle);
    float sinA = sin(-u_CupAngle);
    vec2 delta = screenP - u_CupCenter;
    
    // Rotate to align with cup axes
    vec2 localP = vec2(
        delta.x * cosA - delta.y * sinA,
        delta.x * sinA + delta.y * cosA
    );
    // Remember in WebGL Y is up, but our physics/screen has Y down
    // We adjust local Y coordinates to match physics:
    localP.y = -localP.y; 
    
    // Evaluate cup SDF
    float dCup = sdCup(localP);
    
    // 2. Sample fluid density
    vec4 densitySample = texture(u_DensityTexture, v_TexCoord);
    float totalDensity = densitySample.r + densitySample.g + densitySample.b;
    
    vec3 finalColor = vec3(0.0);
    
    // Standard lighting parameters
    vec3 lightDir = normalize(vec3(0.4, 0.6, 1.0));
    vec3 viewDir = vec3(0.0, 0.0, 1.0);
    vec3 halfVec = normalize(lightDir + viewDir);
    
    // Determine if we are inside the glass wall
    bool isGlass = dCup < 0.0;
    
    if (isGlass) {
        // Render Glass
        vec2 localN = getCupNormal(localP);
        
        // Rotate normal back to screen space
        float cosAR = cos(u_CupAngle);
        float sinAR = sin(u_CupAngle);
        // Flip normal Y for screen space coordinate system
        vec2 screenN = vec2(
            localN.x * cosAR - (-localN.y) * sinAR,
            localN.x * sinAR + (-localN.y) * cosAR
        );
        
        vec3 glassN = normalize(vec3(screenN, 0.3));
        
        // Glass refraction of whatever is behind it
        vec2 refractOffset = glassN.xy * u_GlassRefractionStrength;
        vec2 refractedUV = v_TexCoord + refractOffset;
        
        // Look up density at refracted UV to see if there is fluid behind this glass pixel
        vec4 refractDensitySample = texture(u_DensityTexture, refractedUV);
        float refractDensity = refractDensitySample.r + refractDensitySample.g + refractDensitySample.b;
        
        vec3 bg;
        if (refractDensity >= u_Threshold) {
            // Render fluid behind glass
            vec2 fGrad = getDensityGradient(refractedUV);
            vec3 fN = normalize(vec3(-fGrad * 100.0, 0.25));
            vec2 fRefractUV = refractedUV + fN.xy * u_RefractionStrength;
            vec3 fBg = getBackground(fRefractUV);
            
            vec3 fColor = (refractDensitySample.r * COLOR_MAGENTA + 
                            refractDensitySample.g * COLOR_TEAL + 
                            refractDensitySample.b * COLOR_GOLD) / (refractDensity + 0.0001);
                            
            float depth = clamp((refractDensity - u_Threshold) / (1.0 - u_Threshold), 0.0, 1.0);
            fColor = mix(fColor * 0.4, fColor, depth);
            
            float fFresnel = pow(1.0 - max(dot(fN, viewDir), 0.0), 3.0);
            bg = mix(fColor * 0.85 + fBg * 0.15, vec3(1.0), fFresnel * 0.3);
        } else {
            bg = getBackground(refractedUV);
        }
        
        // Specular highlight on glass
        float spec = pow(max(dot(glassN, halfVec), 0.0), 90.0);
        vec3 specular = vec3(1.2) * spec * 0.85;
        
        // Fresnel reflection
        float fresnel = pow(1.0 - max(dot(glassN, viewDir), 0.0), 5.0);
        
        // Base glass color (slightly bluish white highlights)
        vec3 glassColor = mix(bg, vec3(0.9, 0.95, 1.0), fresnel * 0.5) + specular;
        glassColor += vec3(0.03, 0.05, 0.08); // Glass body color tint
        
        // Anti-alias edge boundary
        float edgeAlpha = smoothstep(-1.5, 0.0, dCup);
        // Sample regular background/fluid color to blend at edge
        vec3 edgeBg;
        if (totalDensity >= u_Threshold) {
            vec2 fGrad = getDensityGradient(v_TexCoord);
            vec3 fN = normalize(vec3(-fGrad * 100.0, 0.25));
            vec2 fRefractUV = v_TexCoord + fN.xy * u_RefractionStrength;
            vec3 fBg = getBackground(fRefractUV);
            vec3 fColor = (densitySample.r * COLOR_MAGENTA + 
                            densitySample.g * COLOR_TEAL + 
                            densitySample.b * COLOR_GOLD) / (totalDensity + 0.0001);
            float depth = clamp((totalDensity - u_Threshold) / (1.0 - u_Threshold), 0.0, 1.0);
            fColor = mix(fColor * 0.4, fColor, depth);
            edgeBg = mix(fColor * 0.85 + fBg * 0.15, vec3(1.0), pow(1.0 - max(dot(fN, viewDir), 0.0), 3.0));
        } else {
            edgeBg = getBackground(v_TexCoord);
        }
        
        finalColor = mix(glassColor, edgeBg, edgeAlpha);
    } 
    else if (totalDensity >= u_Threshold) {
        // Render Fluid metaballs
        vec2 grad = getDensityGradient(v_TexCoord);
        // Scale gradient to get sensible normals
        vec3 normal = normalize(vec3(-grad * 120.0, 0.22));
        
        // Refraction lookup
        vec2 refractOffset = normal.xy * u_RefractionStrength;
        vec2 refractedUV = v_TexCoord + refractOffset;
        vec3 bg = getBackground(refractedUV);
        
        // Blend fluid colors based on density weights
        vec3 fluidColor = (densitySample.r * COLOR_MAGENTA + 
                           densitySample.g * COLOR_TEAL + 
                           densitySample.b * COLOR_GOLD) / (totalDensity + 0.0001);
        
        // Volume thickness coloring (darker/saturated in thick areas)
        float depth = clamp((totalDensity - u_Threshold) / (1.0 - u_Threshold), 0.0, 1.0);
        fluidColor = mix(fluidColor * 0.35, fluidColor, depth);
        
        // Specular highlight on fluid surface
        float spec = pow(max(dot(normal, halfVec), 0.0), 35.0);
        vec3 specular = vec3(1.0) * spec * 0.75;
        
        // Fresnel reflection
        float fresnel = pow(1.0 - max(dot(normal, viewDir), 0.0), 4.0);
        
        // Mix background, fluid color, specular, and reflection
        vec3 fluidColorFinal = mix(fluidColor * 0.8 + bg * 0.2, vec3(1.0), fresnel * 0.35) + specular;
        
        // Add a slight dark border at the liquid boundary for definition
        float borderMask = smoothstep(u_Threshold, u_Threshold + 0.08, totalDensity);
        finalColor = mix(bg * 0.6, fluidColorFinal, borderMask);
        
        // Soften metaball edges (anti-aliasing)
        float aaMask = smoothstep(u_Threshold - 0.02, u_Threshold + 0.02, totalDensity);
        finalColor = mix(bg, finalColor, aaMask);
    } 
    else {
        // Render pure background
        finalColor = getBackground(v_TexCoord);
        
        // Anti-alias cup outer boundary
        float edgeAlpha = smoothstep(0.0, 1.5, dCup);
        if (dCup >= 0.0 && dCup < 1.5) {
            // We are just outside the glass wall. Blend background with a bit of glass rim color
            vec2 localN = getCupNormal(localP);
            float cosAR = cos(u_CupAngle);
            float sinAR = sin(u_CupAngle);
            vec2 screenN = vec2(
                localN.x * cosAR - (-localN.y) * sinAR,
                localN.x * sinAR + (-localN.y) * cosAR
            );
            vec3 glassN = normalize(vec3(screenN, 0.3));
            float spec = pow(max(dot(glassN, halfVec), 0.0), 90.0);
            vec3 glassRimColor = getBackground(v_TexCoord) + vec3(1.2) * spec * 0.85 + vec3(0.08, 0.1, 0.12);
            finalColor = mix(glassRimColor, finalColor, edgeAlpha);
        }
    }
    
    // Tone mapping and gamma correction
    finalColor = pow(finalColor, vec3(1.0 / 2.2));
    
    fragColor = vec4(finalColor, 1.0);
}
`;

export class Renderer {
    constructor(canvas) {
        this.canvas = canvas;
        this.gl = canvas.getContext('webgl2', {
            alpha: false,
            depth: false,
            stencil: false,
            antialias: true,
            premultipliedAlpha: false,
            preserveDrawingBuffer: false
        });
        
        if (!this.gl) {
            throw new Error("WebGL 2.0 not supported!");
        }

        const gl = this.gl;
        
        // Enable alpha blending for pass 1 (additive density accumulation)
        gl.disable(gl.DEPTH_TEST);
        
        // Compile programs
        this.particleProgram = this.createProgram(PARTICLE_VS, PARTICLE_FS);
        this.screenProgram = this.createProgram(SCREEN_VS, SCREEN_FS);
        
        // Setup geometry buffers
        this.initBuffers();
        
        // Setup Framebuffers for double pass metaballs
        this.densityTexture = null;
        this.densityFramebuffer = null;
        this.resizeFramebuffer();
    }

    createShader(type, source) {
        const gl = this.gl;
        const shader = gl.createShader(type);
        gl.shaderSource(shader, source);
        gl.compileShader(shader);
        if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
            const log = gl.getShaderInfoLog(shader);
            gl.deleteShader(shader);
            throw new Error(`Shader compilation error: ${log}`);
        }
        return shader;
    }

    createProgram(vsSource, fsSource) {
        const gl = this.gl;
        const vs = this.createShader(gl.VERTEX_SHADER, vsSource);
        const fs = this.createShader(gl.FRAGMENT_SHADER, fsSource);
        const program = gl.createProgram();
        gl.attachShader(program, vs);
        gl.attachShader(program, fs);
        gl.linkProgram(program);
        
        if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
            const log = gl.getProgramInfoLog(program);
            gl.deleteProgram(program);
            throw new Error(`Program linking error: ${log}`);
        }
        return program;
    }

    initBuffers() {
        const gl = this.gl;
        
        // VBO for particle positions/types (dynamic)
        this.particleBuffer = gl.createBuffer();
        
        // Vertex attributes description for Particle shader
        this.particleVAO = gl.createVertexArray();
        gl.bindVertexArray(this.particleVAO);
        gl.bindBuffer(gl.ARRAY_BUFFER, this.particleBuffer);
        
        // float x, float y
        gl.enableVertexAttribArray(0);
        gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 12, 0); // 2 floats * 4 bytes = 8 bytes
        
        // int type
        gl.enableVertexAttribArray(1);
        gl.vertexAttribIPointer(1, 1, gl.INT, 12, 8); // offset 8 bytes (after x, y)
        
        gl.bindVertexArray(null);

        // Quad geometry for screen pass
        const quadVertices = new Float32Array([
            -1.0, -1.0,
             1.0, -1.0,
            -1.0,  1.0,
            -1.0,  1.0,
             1.0, -1.0,
             1.0,  1.0
        ]);
        
        this.quadBuffer = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, this.quadBuffer);
        gl.bufferData(gl.ARRAY_BUFFER, quadVertices, gl.STATIC_DRAW);
        
        this.screenVAO = gl.createVertexArray();
        gl.bindVertexArray(this.screenVAO);
        gl.enableVertexAttribArray(0);
        gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
        gl.bindVertexArray(null);
    }

    resizeFramebuffer() {
        const gl = this.gl;
        const width = this.canvas.width;
        const height = this.canvas.height;
        
        if (this.densityFramebuffer) {
            gl.deleteFramebuffer(this.densityFramebuffer);
            gl.deleteTexture(this.densityTexture);
        }

        this.densityTexture = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, this.densityTexture);
        // Setup texture storage
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        
        this.densityFramebuffer = gl.createFramebuffer();
        gl.bindFramebuffer(gl.FRAMEBUFFER, this.densityFramebuffer);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.densityTexture, 0);
        
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        gl.bindTexture(gl.TEXTURE_2D, null);
    }

    resize() {
        const width = this.canvas.clientWidth;
        const height = this.canvas.clientHeight;
        if (this.canvas.width !== width || this.canvas.height !== height) {
            this.canvas.width = width;
            this.canvas.height = height;
            this.resizeFramebuffer();
        }
    }

    render(sphSystem, options) {
        const gl = this.gl;
        this.resize();
        
        const width = this.canvas.width;
        const height = this.canvas.height;
        
        // ----------------- PASS 1: RENDER PARTICLE DENSITY TO TEXTURE -----------------
        gl.bindFramebuffer(gl.FRAMEBUFFER, this.densityFramebuffer);
        gl.viewport(0, 0, width, height);
        
        // Clear density texture to (0,0,0,0)
        gl.clearColor(0.0, 0.0, 0.0, 0.0);
        gl.clear(gl.COLOR_BUFFER_BIT);
        
        // Enable additive blending so overlapping density profiles sum up
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.ONE, gl.ONE);
        
        gl.useProgram(this.particleProgram);
        
        // Upload uniforms
        gl.uniform2f(gl.getUniformLocation(this.particleProgram, "u_Resolution"), width, height);
        gl.uniform2f(gl.getUniformLocation(this.particleProgram, "u_CupCenter"), options.cupCenterX, options.cupCenterY);
        gl.uniform1f(gl.getUniformLocation(this.particleProgram, "u_CupAngle"), options.cupAngle);
        gl.uniform1f(gl.getUniformLocation(this.particleProgram, "u_Scale"), options.scale);
        gl.uniform1f(gl.getUniformLocation(this.particleProgram, "u_PointSize"), sphSystem.h * 2.5); // Density radius multiplier
        
        // Gather particle data into a single interleaved Float32Array: [x, y, type_as_float]
        const numParticles = sphSystem.numParticles;
        const bufferData = new Float32Array(numParticles * 3);
        const typeView = new Int32Array(bufferData.buffer); // Cast buffer to write types as int
        
        for (let i = 0; i < numParticles; i++) {
            bufferData[i * 3 + 0] = sphSystem.x[i];
            bufferData[i * 3 + 1] = sphSystem.y[i];
            typeView[i * 3 + 2] = sphSystem.type[i];
        }
        
        gl.bindBuffer(gl.ARRAY_BUFFER, this.particleBuffer);
        gl.bufferData(gl.ARRAY_BUFFER, bufferData, gl.DYNAMIC_DRAW);
        
        gl.bindVertexArray(this.particleVAO);
        gl.drawArrays(gl.POINTS, 0, numParticles);
        gl.bindVertexArray(null);
        
        // ----------------- PASS 2: RENDER FINAL SCREEN QUAD -----------------
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        gl.viewport(0, 0, width, height);
        
        // Disable alpha blending for screen copy (uses procedural background + full opacity copy)
        gl.disable(gl.BLEND);
        
        gl.useProgram(this.screenProgram);
        
        // Bind density texture
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, this.densityTexture);
        gl.uniform1i(gl.getUniformLocation(this.screenProgram, "u_DensityTexture"), 0);
        
        // Screen & Cup uniforms
        gl.uniform2f(gl.getUniformLocation(this.screenProgram, "u_Resolution"), width, height);
        gl.uniform2f(gl.getUniformLocation(this.screenProgram, "u_CupCenter"), options.cupCenterX, options.cupCenterY);
        gl.uniform1f(gl.getUniformLocation(this.screenProgram, "u_CupAngle"), options.cupAngle);
        
        // Multiply physics cup properties by scale factor to render in screen space pixels
        gl.uniform1f(gl.getUniformLocation(this.screenProgram, "u_CupWidth"), sphSystem.cupWidth * options.scale);
        gl.uniform1f(gl.getUniformLocation(this.screenProgram, "u_CupHeight"), sphSystem.cupHeight * options.scale);
        gl.uniform1f(gl.getUniformLocation(this.screenProgram, "u_CupThickness"), 14.0 * options.scale); // Glass thickness
        gl.uniform1f(gl.getUniformLocation(this.screenProgram, "u_CupBottomY"), sphSystem.cupBottomY * options.scale);
        
        // Shader parameters
        gl.uniform1f(gl.getUniformLocation(this.screenProgram, "u_Threshold"), options.threshold);
        gl.uniform1f(gl.getUniformLocation(this.screenProgram, "u_RefractionStrength"), options.refractionStrength);
        gl.uniform1f(gl.getUniformLocation(this.screenProgram, "u_GlassRefractionStrength"), options.glassRefractionStrength);
        
        gl.bindVertexArray(this.screenVAO);
        gl.drawArrays(gl.TRIANGLES, 0, 6);
        gl.bindVertexArray(null);
    }
}
