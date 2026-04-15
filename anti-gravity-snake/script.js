/* --- Audio Synthesis Setup --- */
const AudioContext = window.AudioContext || window.webkitAudioContext;
let audioCtx;

function initAudio() {
    if (!audioCtx) {
        audioCtx = new AudioContext();
    }
    if (audioCtx.state === 'suspended') {
        audioCtx.resume();
    }
}

function playSound(type) {
    if (!audioCtx) return;
    const osc = audioCtx.createOscillator();
    const gainNode = audioCtx.createGain();
    
    osc.connect(gainNode);
    gainNode.connect(audioCtx.destination);
    
    const now = audioCtx.currentTime;
    
    if (type === 'eat_normal') {
        osc.type = 'sine';
        osc.frequency.setValueAtTime(400, now);
        osc.frequency.exponentialRampToValueAtTime(600, now + 0.1);
        gainNode.gain.setValueAtTime(0.3, now);
        gainNode.gain.exponentialRampToValueAtTime(0.01, now + 0.1);
        osc.start(now);
        osc.stop(now + 0.1);
        
        osc.onended = () => { osc.disconnect(); gainNode.disconnect(); };
        
    } else if (type === 'eat_special') {
        osc.type = 'square';
        osc.frequency.setValueAtTime(300, now);
        osc.frequency.exponentialRampToValueAtTime(900, now + 0.2);
        gainNode.gain.setValueAtTime(0.3, now);
        gainNode.gain.exponentialRampToValueAtTime(0.01, now + 0.2);
        osc.start(now);
        osc.stop(now + 0.2);
        
        osc.onended = () => { osc.disconnect(); gainNode.disconnect(); };
        
    } else if (type === 'game_over') {
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(150, now);
        osc.frequency.exponentialRampToValueAtTime(40, now + 0.6);
        gainNode.gain.setValueAtTime(0.4, now);
        gainNode.gain.exponentialRampToValueAtTime(0.01, now + 0.6);
        osc.start(now);
        osc.stop(now + 0.6);
        
        osc.onended = () => { osc.disconnect(); gainNode.disconnect(); };
    }
}

/* --- Constants & Game State Variables --- */
const canvas = document.getElementById("gameCanvas");
const ctx = canvas.getContext("2d");

const scoreEl = document.getElementById("score");
const highScoreEl = document.getElementById("high-score");
const gravityDisplay = document.getElementById("gravity-display");

const overlay = document.getElementById("overlay");
const overlayTitle = document.getElementById("overlay-title");
const overlayText = document.getElementById("overlay-text");
const startBtn = document.getElementById("start-btn");
const pauseBtn = document.getElementById("pause-btn");

const GRID_SIZE = 20;
// We base logical tile count on the fixed canvas size (600 / 20 = 30x30 grid).
// The canvas scales visually via CSS without affecting this logical grid.
const TILE_COUNT = 30; 

const GRAVITY_MODES = {
    NORMAL: { text: "NORMAL GRAVITY", color: "var(--acc-normal)", shadow: "var(--acc-normal)" },
    ANTI: { text: "ANTI-GRAVITY", color: "var(--acc-danger)", shadow: "var(--acc-danger)" },
    ZERO: { text: "ZERO GRAVITY", color: "var(--acc-zero)", shadow: "var(--acc-zero)" }
};

let currentModeKey = "NORMAL";
let snake = [];
let dirX = 1;
let dirY = 0;
let inputQueue = [];

let normalFood = { x: 0, y: 0 };
let specialFood = null; 
let specialSpawnCounter = 0; 

let score = 0;
let highScore = localStorage.getItem("snakeHighScore") || 0;
highScoreEl.innerText = highScore;

let isPlaying = false;
let isPaused = false;
let animationId;
let lastRenderTime = 0;

let baseInterval = 130; 
let currentInterval = baseInterval;


/* --- Core Functions --- */

function initSnake() {
    snake = [
        { x: 15, y: 15 },
        { x: 14, y: 15 },
        { x: 13, y: 15 }
    ];
    dirX = 1;
    dirY = 0;
    inputQueue = [];
}

function spawnNormalFood() {
    let valid = false;
    while (!valid) {
        normalFood.x = Math.floor(Math.random() * TILE_COUNT);
        normalFood.y = Math.floor(Math.random() * TILE_COUNT);
        valid = !isPositionOnSnake(normalFood, snake) && 
                !(specialFood && normalFood.x === specialFood.x && normalFood.y === specialFood.y);
    }
}

function spawnSpecialFood() {
    let valid = false;
    // Special food lives for a set amount of active ms logic time
    specialFood = { x: 0, y: 0, activeTime: 10000 }; 
    while (!valid) {
        specialFood.x = Math.floor(Math.random() * TILE_COUNT);
        specialFood.y = Math.floor(Math.random() * TILE_COUNT);
        valid = !isPositionOnSnake(specialFood, snake) && 
                !(normalFood.x === specialFood.x && normalFood.y === specialFood.y);
    }
}

function isPositionOnSnake(pos, snakeBody) {
    return snakeBody.some(segment => segment.x === pos.x && segment.y === pos.y);
}

function setGravityMode(modeName) {
    currentModeKey = modeName;
    const mode = GRAVITY_MODES[modeName];
    gravityDisplay.innerText = mode.text;
    gravityDisplay.style.color = mode.color;
    gravityDisplay.style.textShadow = `0 0 10px ${mode.shadow}`;
}

function handleInput() {
    if (inputQueue.length === 0) return;
    const key = inputQueue.shift();

    let intendedDirX = 0;
    let intendedDirY = 0;

    switch (key) {
        case 'ArrowUp':    intendedDirY = -1; break;
        case 'ArrowDown':  intendedDirY = 1; break;
        case 'ArrowLeft':  intendedDirX = -1; break;
        case 'ArrowRight': intendedDirX = 1; break;
        default: return;
    }

    // Apply anti-gravity swap for input
    if (currentModeKey === "ANTI") {
        intendedDirX = -intendedDirX;
        intendedDirY = -intendedDirY;
    }

    // Edge Case: Prevent reverse direction and redundant parallel axis input
    if (intendedDirX !== 0 && dirX !== 0) return; 
    if (intendedDirY !== 0 && dirY !== 0) return; 

    dirX = intendedDirX;
    dirY = intendedDirY;
}

function updateGame() {
    handleInput();

    const head = { x: snake[0].x + dirX, y: snake[0].y + dirY };

    // Wall collision & Zero Gravity Wrapping
    if (currentModeKey === "ZERO") {
        if (head.x < 0) head.x = TILE_COUNT - 1;
        if (head.x >= TILE_COUNT) head.x = 0;
        if (head.y < 0) head.y = TILE_COUNT - 1;
        if (head.y >= TILE_COUNT) head.y = 0;
    } else {
        if (head.x < 0 || head.x >= TILE_COUNT || head.y < 0 || head.y >= TILE_COUNT) {
            gameOver();
            return;
        }
    }

    // Self collision execution
    if (isPositionOnSnake(head, snake)) {
        gameOver();
        return;
    }

    snake.unshift(head);

    // Food Consumption
    if (head.x === normalFood.x && head.y === normalFood.y) {
        score += 10;
        playSound('eat_normal');
        spawnNormalFood();
        specialSpawnCounter++;
        
        // Spawn special item every 5 normal foods
        if (specialSpawnCounter >= 5 && !specialFood) {
            specialSpawnCounter = 0;
            spawnSpecialFood();
        }
        updateScore();
        increaseSpeed();
    } 
    else if (specialFood && head.x === specialFood.x && head.y === specialFood.y) {
        score += 50;
        playSound('eat_special');
        specialFood = null;
        
        // Change gravity mode
        const modes = ["NORMAL", "ANTI", "ZERO"];
        let nextMode = modes[Math.floor(Math.random() * modes.length)];
        while (nextMode === currentModeKey) {
            nextMode = modes[Math.floor(Math.random() * modes.length)];
        }
        setGravityMode(nextMode);
        updateScore();
    } 
    else {
        snake.pop(); // Remove tail, length stays same
    }

    // Special Food Decay
    if (specialFood && isPlaying && !isPaused) {
        specialFood.activeTime -= currentInterval;
        if (specialFood.activeTime <= 0) {
            specialFood = null;
        }
    }
}

function drawGame() {
    // Clear canvas entirely
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    // Grid rendering (optional, subtle background effect)
    ctx.strokeStyle = "rgba(255, 255, 255, 0.03)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = 0; x <= canvas.width; x += GRID_SIZE) {
        ctx.moveTo(x, 0);
        ctx.lineTo(x, canvas.height);
    }
    for (let y = 0; y <= canvas.height; y += GRID_SIZE) {
        ctx.moveTo(0, y);
        ctx.lineTo(canvas.width, y);
    }
    ctx.stroke();

    // Draw snake body
    snake.forEach((segment, index) => {
        ctx.fillStyle = index === 0 ? "#4ade80" : "#22c55e"; 
        ctx.shadowBlur = 10;
        ctx.shadowColor = ctx.fillStyle;
        
        /* Adds a tiny gap between segments for visual polish */
        ctx.fillRect(segment.x * GRID_SIZE + 1, segment.y * GRID_SIZE + 1, GRID_SIZE - 2, GRID_SIZE - 2);
        ctx.shadowBlur = 0; 
    });

    // Draw normal food
    ctx.fillStyle = "#3b82f6";
    ctx.shadowBlur = 15;
    ctx.shadowColor = ctx.fillStyle;
    ctx.beginPath();
    ctx.arc(
        normalFood.x * GRID_SIZE + GRID_SIZE/2, 
        normalFood.y * GRID_SIZE + GRID_SIZE/2, 
        GRID_SIZE/2.5, 0, Math.PI * 2
    );
    ctx.fill();

    // Draw special food
    if (specialFood) {
        // Dynamic pulsing
        const pulse = Math.abs(Math.sin(performance.now() / 150)) * 6;
        ctx.fillStyle = "#a855f7";
        ctx.shadowBlur = 15 + pulse;
        ctx.shadowColor = ctx.fillStyle;
        
        ctx.beginPath();
        const cx = specialFood.x * GRID_SIZE + GRID_SIZE/2;
        const cy = specialFood.y * GRID_SIZE + GRID_SIZE/2;
        // Diamond Shape
        ctx.moveTo(cx, cy - GRID_SIZE/2);
        ctx.lineTo(cx + GRID_SIZE/2, cy);
        ctx.lineTo(cx, cy + GRID_SIZE/2);
        ctx.lineTo(cx - GRID_SIZE/2, cy);
        ctx.fill();
    }
    ctx.shadowBlur = 0;
}

function updateScore() {
    scoreEl.innerText = score;
    if (score > highScore) {
        highScore = score;
        highScoreEl.innerText = highScore;
        localStorage.setItem("snakeHighScore", highScore);
    }
}

function increaseSpeed() {
    // Drop interval by 3ms for every 50 score, limit capping at 50ms absolute max speed
    currentInterval = Math.max(50, baseInterval - Math.floor(score / 50) * 3);
}

function gameLoop(currentTime) {
    if (!isPlaying || isPaused) return;

    animationId = requestAnimationFrame(gameLoop);

    const msSinceLastRender = currentTime - lastRenderTime;
    if (msSinceLastRender < currentInterval) return;

    lastRenderTime = currentTime;

    updateGame();
    if (isPlaying) {
        drawGame();
    }
}

function resetGame() {
    initAudio();
    initSnake();
    
    score = 0;
    updateScore();
    currentInterval = baseInterval;
    
    setGravityMode("NORMAL");
    
    specialFood = null;
    specialSpawnCounter = 0;
    spawnNormalFood();
    
    lastRenderTime = performance.now();
    isPlaying = true;
    isPaused = false;
    
    // UI Resets
    overlay.classList.add("hidden");
    pauseBtn.disabled = false;
    pauseBtn.innerText = "PAUSE";
    pauseBtn.style.background = "transparent";
    
    // Clear Input queue
    inputQueue = [];

    cancelAnimationFrame(animationId);
    animationId = requestAnimationFrame(gameLoop);
}

function gameOver() {
    playSound('game_over');
    isPlaying = false;
    pauseBtn.disabled = true;
    
    overlayTitle.innerText = "CRASHED";
    overlayTitle.style.color = "var(--acc-danger)";
    overlayTitle.style.textShadow = "0 0 15px var(--acc-danger), 0 0 30px var(--acc-danger)";
    
    overlayText.innerText = `Final Score: ${score}`;
    startBtn.innerText = "REBOOT SYSTEM";
    overlay.classList.remove("hidden");
}

function togglePause() {
    if (!isPlaying) return;
    
    isPaused = !isPaused;
    if (isPaused) {
        pauseBtn.innerText = "RESUME";
        pauseBtn.style.background = "var(--acc-normal)";
        overlayTitle.innerText = "SYSTEM PAUSED";
        overlayTitle.style.color = "#fff";
        overlayTitle.style.textShadow = "0 0 10px rgba(255,255,255,0.3)";
        overlayText.innerText = "Press Space or Resume to continue";
        startBtn.style.display = "none";
        
        // Hide instructions & legends during runtime pauses for cleaner UI
        const instructions = document.querySelector('.instructions');
        const modesInfo = document.querySelector('.modes-info');
        if (instructions) instructions.style.display = 'none';
        if (modesInfo) modesInfo.style.display = 'none';
        
        overlay.classList.remove("hidden");
    } else {
        pauseBtn.innerText = "PAUSE";
        pauseBtn.style.background = "transparent";
        startBtn.style.display = "block";
        overlay.classList.add("hidden");
        
        lastRenderTime = performance.now();
        animationId = requestAnimationFrame(gameLoop);
    }
}

// Global Event Listeners
window.addEventListener("keydown", (e) => {
    // Prevent default browser scrolling for arrow keys and spacebar
    if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", " "].includes(e.key)) {
        e.preventDefault();
    }

    if (e.key === " ") {
        if (!isPlaying) {
            resetGame();
        } else {
            initAudio(); // Resume context if suspended
            togglePause();
        }
        return;
    }

    if (!isPlaying || isPaused) return;

    if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(e.key)) {
        // Enforce max queue length to avoid stacking excessive inputs
        if (inputQueue.length < 2) {
            // Prevent consecutive duplicate keys
            if (inputQueue[inputQueue.length - 1] !== e.key) { 
                inputQueue.push(e.key);
            }
        }
    }
});

startBtn.addEventListener("click", resetGame);

pauseBtn.addEventListener("click", () => {
    initAudio();
    togglePause();
});

// Render static initial frame for aesthetic appeal before start
function initialRender() {
    // Draw subtle grid
    ctx.strokeStyle = "rgba(255, 255, 255, 0.03)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = 0; x <= canvas.width; x += GRID_SIZE) {
        ctx.moveTo(x, 0);
        ctx.lineTo(x, canvas.height);
    }
    for (let y = 0; y <= canvas.height; y += GRID_SIZE) {
        ctx.moveTo(0, y);
        ctx.lineTo(canvas.width, y);
    }
    ctx.stroke();
    
    // Draw dummy snake
    const demoSnake = [{x: 15, y: 15}, {x: 14, y: 15}, {x: 13, y: 15}];
    demoSnake.forEach((segment, index) => {
        ctx.fillStyle = index === 0 ? "#4ade80" : "#22c55e"; 
        ctx.fillRect(segment.x * GRID_SIZE + 1, segment.y * GRID_SIZE + 1, GRID_SIZE - 2, GRID_SIZE - 2);
    });
}
initialRender();
