let gameStarted = false;
let pressedSpace = false;
let gameTimer = null;
let currentTime = 30;
let difficulty = 30;

let currentLevel = 1;
let oldHighScore = localStorage.getItem('highScore');
let controlss = null;
document.addEventListener("keydown", function(event) {
    if (event.code === 'Space') {
        pressedSpace = true;
    }
});

document.addEventListener("click", function() {
    if (gameStarted) {
        controlss.lock();
    }
})
export function initIntroScreen(onGameStart, controls) {
    pressedSpace = false;
    controlss = controls;

    const introScreen = document.getElementById('intro-screen');
    const countdownScreen = document.getElementById('countdown-screen');
    const startButton = document.getElementById('start-game-btn');
    const countdownNumber = document.getElementById('countdown-number');

    startButton.addEventListener('click', async () => {
        introScreen.style.display = 'none';

        countdownScreen.style.display = 'flex';
        document.getElementById("mazeCanvas").classList.add('counting-down');
        controls.lock();

        await startCountdown(countdownNumber);

        countdownScreen.style.display = 'none';

        document.getElementById("mazeCanvas").classList.remove('counting-down');
        document.body.classList.add('game-active');

        gameStarted = true;
        onGameStart();
        startButton.removeEventListener('click', startButton)
    });
}

export function nextStage(onGameStart, controls) {
    document.body.classList.remove('game-active');
    pressedSpace = false;
    gameStarted = false;

    const introScreen = document.getElementById('intro-screen');
    const name = document.getElementById('name');
    const description = document.getElementById('description');
    name.innerText = "Level " + (currentLevel + 1);
    difficulty = 29 + (currentLevel < 5 ? 1 : Math.floor(((currentLevel - 5) + 1) * 5)); // this is completely arbitrary and has no meaning whatsoever

    description.innerText = (currentLevel === 1 ? "The maze is now finally randomized!" : "The maze is now larger, and more complex. " + (currentLevel < 5 ? "You still only have 30 seconds." : "You now have " + difficulty + " seconds to complete it."));
    localStorage.setItem('highScore', Math.max(currentLevel, localStorage.getItem('highScore') || 0).toString());
    const highScore = document.getElementById('high-score');
    if (currentLevel > oldHighScore) {
        highScore.innerText = "New High Score: " + currentLevel;
    }
    currentLevel += 1;
    const countdownScreen = document.getElementById('countdown-screen');
    const startButton = document.getElementById('start-game-btn');
    const countdownNumber = document.getElementById('countdown-number');
    introScreen.style.display = 'flex'; // Changed from 'inline' to 'flex'


    startButton.addEventListener('click', async () => {
        introScreen.style.display = 'none';

        countdownScreen.style.display = 'flex';
        document.getElementById("mazeCanvas").classList.add('counting-down');
        controls.lock();

        // I don't particularly understand why this works; but according to what I've read, it does work.
        // shouldn't this be locking up the main loop?
        await startCountdown(countdownNumber);

        countdownScreen.style.display = 'none';

        document.getElementById("mazeCanvas").classList.remove('counting-down');
        document.body.classList.add('game-active');
        pressedSpace = false;

        gameStarted = true;
    });
}

function startCountdown(countdownElement) {
    // I promise nothing
    return new Promise((resolve) => {
        let count = 15;

        const updateCountdown = () => {
            countdownElement.textContent = count;
            countdownElement.style.animation = 'none';
            countdownElement.offsetHeight;
            countdownElement.style.animation = 'pulse 1s ease-in-out';

            if (pressedSpace) count = 0;


            count--;

            if (count < 0) {
                countdownElement.textContent = 'GO!';
                setTimeout(() => {
                    resolve();
                }, 500);
            } else {
                setTimeout(updateCountdown, 1000);
            }
        };

        updateCountdown();
    });
}

export function startGameTimer() {
    currentTime = difficulty;

    const timerValue = document.getElementById('timer-value');
    const timerDisplay = document.querySelector('.timer-display');

    timerDisplay.classList.remove('timer-warning');

    timerValue.textContent = currentTime;

    // why do I need this??? it fixes the infinite loop...
    // update: i'm stupid
    if (gameTimer) {
        clearInterval(gameTimer);
    }

    gameTimer = setInterval(() => {
        currentTime -= 0.01;
        timerValue.textContent = currentTime.toFixed(2);

        if (currentTime <= 10) {
            timerDisplay.classList.add('timer-warning');
        }

        if (currentTime <= 0) {
            clearInterval(gameTimer);
            gameTimer = null;

            document.body.classList.remove("game-active");
            document.getElementById('threeCanvas').classList.remove('counting-down');

            document.body.backgroundColor = "#ff0000";
            location.reload();

        }
    }, 10);
}

export function stopGameTimer() {
    if (gameTimer) {
        clearInterval(gameTimer);
        gameTimer = null;
    }
}