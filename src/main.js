import * as THREE from 'three';
import {MathUtils, Vector3} from 'three';

import {PointerLockControls} from 'three/addons/controls/PointerLockControls.js';
import generate from "./generate-maze/maze.js";
import * as PF from './pathfinder/PathFinding.js';
import DiagonalMovement from "./pathfinder/core/DiagonalMovement.js";
import {Sky} from 'three/addons/objects/Sky.js';

import * as UI from './ui.js'
import {nextStage} from './ui.js'

let camera, scene = new THREE.Scene(), renderer, controls;

let objects = [];
let removals = [];

const highScore = document.getElementById('high-score');
let hs = localStorage.getItem('highScore');
highScore.innerText = hs == null ? "" : "Current High Score: " + hs;
let raycaster;

let moveForward = false;
let moveBackward = false;
let moveLeft = false;
let moveRight = false;
let sprinting = false;
let canJump = false;

// state
let size = 8;
let path;
let index = 0;

let prevTime = performance.now();
const velocity = new THREE.Vector3();
const color = new THREE.Color();

const DEBUG = false;


const cellSize = 20;
const halfCell = cellSize / 2;
const halfWall = 20;
const bricks = new THREE.TextureLoader().load('/bricks.png');
bricks.wrapS = THREE.RepeatWrapping;
bricks.wrapT = THREE.RepeatWrapping;
bricks.repeat.set(2, 3)
let plane = new THREE.BoxGeometry(cellSize, 40, 0.7);
const boxMaterial = new THREE.MeshStandardMaterial({
    side: THREE.DoubleSide,
    map: bricks
});

const glassMaterial = new THREE.MeshPhongMaterial({
    color: 0x87CEEB,
    transparent: true,
    opacity: 0.3,
    side: THREE.DoubleSide
});


function toYX(maze) {
    const grid = [];
    for (let x = 0; x < maze[0].length; x++) {
        grid[x] = [];
        for (let y = 0; y < maze.length; y++) {
            grid[x][y] = maze[y][x];
        }
    }

    return grid;
}

// https://stackoverflow.com/questions/521295/seeding-the-random-number-generator-in-javascript
function sfc32(a, b, c, d) {
    return function () {
        a |= 0;
        b |= 0;
        c |= 0;
        d |= 0;
        let t = (a + b | 0) + d | 0;
        d = d + 1 | 0;
        a = b ^ b >>> 9;
        b = c + (c << 3) | 0;
        c = (c << 21 | c >>> 11);
        c = c + t | 0;
        return (t >>> 0) / 4294967296;
    }
}

function isEdgeWall(x, y, mazeSize, wallType, seed) {
    let wallX, wallY;

    // probably a better way to do this
    if (wallType === 'top') {
        wallX = x;
        wallY = y - 1;
    } else if (wallType === 'bottom') {
        wallX = x;
        wallY = y;
    } else if (wallType === 'left') {
        wallX = x - 1;
        wallY = y;
    } else if (wallType === 'right') {
        wallX = x;
        wallY = y;
    } else {
        throw new Error("Invalid wall type");
    }

    let xx = (wallX * wallY + Math.floor(seed)) % 3 === 0;
    return xx;
}

function adjustUVs(geometry, uOffset, vOffset, uScale, vScale) {
    const uv = geometry.attributes.uv;
    for (let i = 0; i < uv.count; i++) {
        const u = uv.getX(i);
        const v = uv.getY(i);
        uv.setXY(i, uOffset + u * uScale, vOffset + v * vScale);
    }
    uv.needsUpdate = true;
}

function createWallWithWindow(position, rotation, seed) {
    const wallGroup = new THREE.Group();

    const windowWidth = 8;
    const windowHeight = 12;
    const windowBottom = 8;

    const FULL_W = cellSize;
    const FULL_H = 40;

    const W = 8; // window width
    const H = 12; // window height
    const B = 8; //bottom
    const T = FULL_H - B - H; //top
    const S = (FULL_W - W) / 2; //sides

    const bottomGeo = new THREE.BoxGeometry(cellSize, windowBottom, 0.7);
    const bottomWall = new THREE.Mesh(bottomGeo, boxMaterial);
    bottomWall.position.set(0, windowBottom / 2 - halfWall, 0);
    adjustUVs(bottomGeo, 0, 0, 1, B / FULL_H);

    wallGroup.add(bottomWall);

    const topHeight = 40 - windowBottom - windowHeight;
    const topGeo = new THREE.BoxGeometry(cellSize, topHeight, 0.7);
    adjustUVs(topGeo, 0, (B + H) / FULL_H, 1, T / FULL_H);
    const topWall = new THREE.Mesh(topGeo, boxMaterial);
    topWall.position.set(0, windowBottom + windowHeight + topHeight / 2 - halfWall, 0);

    wallGroup.add(topWall);

    const sideWidth = (cellSize - windowWidth) / 2;
    const leftGeo = new THREE.BoxGeometry(sideWidth, windowHeight, 0.7);
    adjustUVs(leftGeo, 0, B / FULL_H, S / FULL_W, H / FULL_H);
    const leftWall = new THREE.Mesh(leftGeo, boxMaterial);
    leftWall.position.set(-cellSize / 2 + sideWidth / 2, windowBottom + windowHeight / 2 - halfWall, 0);

    wallGroup.add(leftWall);

    const rightGeo = new THREE.BoxGeometry(sideWidth, windowHeight, 0.7);
    adjustUVs(rightGeo, (FULL_W - S) / FULL_W, B / FULL_H, S / FULL_W, H / FULL_H);
    const rightWall = new THREE.Mesh(rightGeo, boxMaterial);
    rightWall.position.set(cellSize / 2 - sideWidth / 2, windowBottom + windowHeight / 2 - halfWall, 0);

    wallGroup.add(rightWall);

    const glassGeo = new THREE.BoxGeometry(windowWidth, windowHeight, 0.2);
    const glass = new THREE.Mesh(glassGeo, glassMaterial);
    glass.position.set(0, windowBottom + windowHeight / 2 - halfWall, 0);
    wallGroup.add(glass);

    if (rotation) {
        wallGroup.rotateY(rotation);
    }

    wallGroup.position.copy(position);

    return wallGroup;
}


function generateMaze(sze, seed) {
    size = sze;
    const maze = generate(sze, sze, true, seed);

    let grid = new PF.Grid(sze, sze, maze);
    let findr = new PF.AStarFinder(DiagonalMovement.Never);
    globalThis.path = findr.findPath(0, 0, sze - 1, sze - 1, grid);
    index = 0;
    drawMaze(maze, cellSize, globalThis.path);

    console.log(path)

    // probably a good idea to stop people from just walking out of the maze
    const startBarrier = new THREE.BoxGeometry(cellSize, 40, 1);
    const barrierMaterial = new THREE.MeshStandardMaterial({
        color: 0x8B4513,
        roughness: 0.7,
        metalness: 0.1
    });
    const barrier = new THREE.Mesh(startBarrier, barrierMaterial);

    barrier.position.set(halfCell, 10, -1 * cellSize);

    scene.add(barrier);
    objects.push(barrier);

    // Add left barrier
    const leftBarrier = new THREE.BoxGeometry(1, 40, cellSize);
    const leftBarrierMesh = new THREE.Mesh(leftBarrier, barrierMaterial);
    leftBarrierMesh.position.set(-0, 10, halfCell + (-1 * cellSize));
    scene.add(leftBarrierMesh);
    objects.push(leftBarrierMesh);

    const rightBarrier = new THREE.BoxGeometry(1, 40, cellSize);
    const rightBarrierMesh = new THREE.Mesh(rightBarrier, barrierMaterial);
    rightBarrierMesh.position.set(cellSize + 0, 10, halfCell + (-1 * cellSize));
    scene.add(rightBarrierMesh);
    objects.push(rightBarrierMesh);

    for (let x = 0; x < maze.length; x++) {
        for (let y = 0; y < maze[x].length; y++) {
            const cell = maze[y][x];

            const worldX = x * cellSize;
            const worldZ = y * cellSize;

            if (cell.top) {
                const wallPos = new THREE.Vector3(worldX + halfCell, halfWall, worldZ);

                if (isEdgeWall(x, y, sze, 'top', seed)) {
                    const window = createWallWithWindow(wallPos, Math.PI, seed);
                    scene.add(window);
                    removals.push(window)
                    window.children.forEach(part => objects.push(part));
                } else {
                    const wall = new THREE.Mesh(plane, boxMaterial);
                    wall.rotateY(Math.PI);
                    wall.position.copy(wallPos);
                    scene.add(wall);
                    objects.push(wall);
                }
            }

            if (cell.bottom) {
                const wallPos = new THREE.Vector3(worldX + halfCell, halfWall, worldZ + cellSize);

                if (isEdgeWall(x, y, sze, 'bottom', seed)) {
                    const window = createWallWithWindow(wallPos, 0, seed);
                    scene.add(window);
                    removals.push(window)
                    window.children.forEach(part => objects.push(part));
                } else {
                    const wall = new THREE.Mesh(plane, boxMaterial);
                    wall.position.copy(wallPos);
                    scene.add(wall);
                    objects.push(wall);
                }
            }

            if (cell.left) {
                const wallPos = new THREE.Vector3(worldX, halfWall, worldZ + halfCell);

                if (isEdgeWall(x, y, sze, 'left', seed)) {
                    const window = createWallWithWindow(wallPos, -Math.PI / 2, seed);
                    scene.add(window);
                    removals.push(window)
                    window.children.forEach(part => objects.push(part));
                } else {
                    const wall = new THREE.Mesh(plane, boxMaterial);
                    wall.rotateY(-Math.PI / 2);
                    wall.position.copy(wallPos);
                    scene.add(wall);
                    objects.push(wall);
                }
            }

            if (cell.right) {
                const wallPos = new THREE.Vector3(worldX + cellSize, halfWall, worldZ + halfCell);

                if (isEdgeWall(x, y, sze, 'right', seed)) {
                    const window = createWallWithWindow(wallPos, Math.PI / 2, seed);
                    scene.add(window);
                    removals.push(window)
                    window.children.forEach(part => objects.push(part));
                } else {
                    const wall = new THREE.Mesh(plane, boxMaterial);
                    wall.rotateY(Math.PI / 2);
                    wall.position.copy(wallPos);
                    scene.add(wall);
                    objects.push(wall);
                }
            }
        }
    }
}

function drawMaze(grid, cellSize, path) {
    const rows = grid.length;
    const cols = grid[0].length;
    const canvas = document.getElementById('mazeCanvas');
    canvas.width = cols * cellSize;
    canvas.height = rows * cellSize;
    const ctx = canvas.getContext('2d');
    ctx.strokeStyle = '#fbfbfb';
    ctx.lineWidth = 2;
    ctx.save();

    // so. Funny story.
    // I realized very late in that it was impossible to read the maze when it is *literally upside down*.
    ctx.translate(canvas.width, canvas.height);
    ctx.scale(-1, -1);
    ctx.beginPath();
    for (let y = 0; y < rows; y++) {
        for (let x = 0; x < cols; x++) {
            const cell = grid[y][x];
            const px = x * cellSize;
            const py = y * cellSize;

            if (cell.top) {
                ctx.moveTo(px, py);
                ctx.lineTo(px + cellSize, py);
            }

            if (cell.right) {
                ctx.moveTo(px + cellSize, py);
                ctx.lineTo(px + cellSize, py + cellSize);
            }

            if (cell.bottom) {
                ctx.moveTo(px + cellSize, py + cellSize);
                ctx.lineTo(px, py + cellSize);
            }

            if (cell.left) {
                ctx.moveTo(px, py + cellSize);
                ctx.lineTo(px, py);
            }
        }
    }
    ctx.stroke();
    ctx.beginPath();

    ctx.strokeStyle = '#0de8a8';
    ctx.lineWidth = 5;
    ctx.moveTo(0.5, 0.5);

    for (let i = 1; i < path.length; i++) {
        const [x, y] = path[i];
        ctx.lineTo(x * cellSize + cellSize / 2, y * cellSize + cellSize / 2);
    }

    ctx.stroke();
    ctx.restore();
}

camera = new THREE.PerspectiveCamera(75, window.innerWidth / window.innerHeight, 1, 1000);
camera.position.x = 10;
camera.position.y = 10;
controls = new PointerLockControls(camera, document.body);

function init() {


    scene.background = new THREE.Color(0xff0000);
    scene.fog = new THREE.Fog(0xffffff, 0, 750);

    const light = new THREE.DirectionalLight(0xeeeeff, 2.5);
    const light2 = new THREE.AmbientLight(0xeeeeff, 0.5);
    light.position.set(0.0, 0.9, 0.5)
    scene.add(light);
    scene.add(light2);
    const sky = new Sky();
    sky.scale.setScalar(450000);

    const phi = MathUtils.degToRad(90);
    const theta = MathUtils.degToRad(0);
    sky.material.uniforms.sunPosition.value = new Vector3().setFromSphericalCoords(1, phi, theta);

    scene.add(sky);

    const blocker = document.getElementById('blocker');
    document.addEventListener('click', function () {
        //controls.lock();
    });

    controls.addEventListener('lock', function () {
        // todo: what


    });

    controls.addEventListener('unlock', function () {
        // todo: what


    });

    scene.add(controls.object);
    window.onscroll = function () {
        window.scrollTo(0, 0);
    };
    const onKeyDown = function (event) {

        switch (event.code) {

            case 'ArrowUp':
            case 'KeyW':
                moveForward = true;
                break;

            case 'ArrowLeft':
            case 'KeyA':
                moveLeft = true;
                break;

            case 'ArrowDown':
            case 'KeyS':
                moveBackward = true;
                break;

            case 'ArrowRight':
            case 'KeyD':
                moveRight = true;
                break;
            case 'ShiftLeft':
                sprinting = true;
                break;
            case 'ControlLeft':
                if (DEBUG) camera.position.set((cellSize * globalThis.path[index][0]) + halfCell, 10, (cellSize * globalThis.path[index][1]) + halfCell);
                index++;
                break;

            case 'Space':
                if (canJump === true) velocity.y += 350;
                canJump = false;
                break;

            default:
                console.log(event.code);

        }

    };

    const onKeyUp = function (event) {

        switch (event.code) {

            case 'ArrowUp':
            case 'KeyW':
                moveForward = false;
                break;

            case 'ArrowLeft':
            case 'KeyA':
                moveLeft = false;
                break;

            case 'ArrowDown':
            case 'KeyS':
                moveBackward = false;
                break;

            case 'ArrowRight':
            case 'KeyD':
                moveRight = false;
                break;
            case 'KeyX':
                if (DEBUG) regenMaze(size + 1);
                break;
            case 'ShiftLeft':
                sprinting = false;
                break;

        }

    };

    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('keyup', onKeyUp);

    raycaster = new THREE.Raycaster(new THREE.Vector3(), new THREE.Vector3(0, -1, 0), 0, 1.0);

    let floorGeometry = new THREE.PlaneGeometry(cellSize * 48, cellSize * 48, 100, 1);
    floorGeometry.rotateX(-Math.PI / 2);

    let position = floorGeometry.attributes.position;


    floorGeometry = floorGeometry.toNonIndexed(); // ensure each face has unique vertices; stolen from threejs examples

    position = floorGeometry.attributes.position;
    const colorsFloor = [];

    for (let i = 0, l = position.count; i < l; i++) {

        color.set(i % 2 === 0 ? 0xd69d67 : 0xab7f55);
        colorsFloor.push(color.r, color.g, color.b);

    }

    floorGeometry.setAttribute('color', new THREE.Float32BufferAttribute(colorsFloor, 3));

    const floorMaterial = new THREE.MeshStandardMaterial({vertexColors: true});
    floorMaterial.roughness = 0.4
    floorMaterial.metalness = 0.1

    const floor = new THREE.Mesh(floorGeometry, floorMaterial);
    scene.add(floor);

    //

    let threeCanvas = document.getElementById('threeCanvas');
    renderer = new THREE.WebGLRenderer({antialias: true, canvas: threeCanvas});
    renderer.setPixelRatio(window.devicePixelRatio);
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.setAnimationLoop(animate);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    document.body.appendChild(renderer.domElement);

    //

    window.addEventListener('resize', onWindowResize);

    UI.showUI();
}

function onWindowResize() {

    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();

    renderer.setSize(window.innerWidth, window.innerHeight);

}


function animate() {
    const time = performance.now();

    if (controls.isLocked === true) {
        if (Math.floor(camera.position.x / cellSize) === (size - 1) && Math.floor(camera.position.z / cellSize) === (size - 1)) {
            console.log("DONE")

            camera.position.set(0.5 * cellSize, 10, 0.5 * cellSize - (1 * cellSize))
            controls.object.lookAt(1, 0, 0)
            // WHAT IS THIS
            // update: IT WORKS, I DO NOT CARE ANYMORE
            camera.quaternion.set(0, 1, 0, 0)
            regenMaze(size + 1);
            controls.unlock();
            nextStage(() => {
            }, controls)
        }
        const delta = (time - prevTime) / 1000;

        // "gravity"

        velocity.x -= velocity.x * 10.0 * delta;
        velocity.z -= velocity.z * 10.0 * delta;
        velocity.y -= 9.8 * 100.0 * delta;

        const inputVector = new THREE.Vector3();
        inputVector.z = Number(moveForward) - Number(moveBackward);
        inputVector.x = Number(moveLeft) - Number(moveRight);
        inputVector.normalize();

        let accel = sprinting ? 1000.0 : 400.0;

        if (inputVector.length() > 0) {
            inputVector.transformDirection(camera.matrixWorld);
            inputVector.y = 0; // good thing we can never jump!
            inputVector.normalize();

            velocity.x -= inputVector.x * accel * delta;
            velocity.z -= inputVector.z * accel * delta;
        }

        const intendedMovement = new THREE.Vector3(
            velocity.x * delta,
            0,
            velocity.z * delta
        );

        // actual collision logic. It's not good.
        const safeMovement = resolveAxisCollisions(camera.position, intendedMovement, objects, 2, camera.position.y);

        camera.position.x += safeMovement.x;
        camera.position.z += safeMovement.z;
        camera.position.y += velocity.y * delta;

        if (camera.position.y <= 10) {
            velocity.y = 0;
            camera.position.y = 10;
            if (DEBUG) {
                canJump = true;
            }
        }
    }

    prevTime = time;
    renderer.render(scene, camera);
}

// This sucks. It's a mix of examples.
function resolveAxisCollisions(position, moveVector, objects, playerRadius, rayHeight) {
    const safeMove = new THREE.Vector3();
    const testSphere = new THREE.Sphere();

    // From my understanding, the only reason I can get away with bounding boxes is that the walls are all axis-aligned.
    // Luckily, I'm lazy, so that's the case.
    {
        const centerX = new THREE.Vector3(
            position.x + moveVector.x,
            rayHeight,
            position.z
        );
        testSphere.set(centerX, playerRadius);

        let blocked = false;
        for (const obj of objects) {
            if (!obj.geometry.boundingBox)
                obj.geometry.computeBoundingBox();

            const box = obj.geometry.boundingBox.clone()
                .applyMatrix4(obj.matrixWorld);
            if (box.intersectsSphere(testSphere)) {
                blocked = true;
                break;
            }
        }
        safeMove.x = blocked ? 0 : moveVector.x;
    }

    // same thing on Z axis (hey, where's Y? wow, I just turned off jumping, problem solved!)
    {
        const centerZ = new THREE.Vector3(
            position.x + safeMove.x,
            rayHeight,
            position.z + moveVector.z
        );
        testSphere.set(centerZ, playerRadius);

        let blocked = false;
        for (const obj of objects) {
            if (!obj.geometry.boundingBox) obj.geometry.computeBoundingBox();
            const box = obj.geometry.boundingBox.clone()
                .applyMatrix4(obj.matrixWorld);
            if (box.intersectsSphere(testSphere)) {
                blocked = true;
                break;
            }
        }
        safeMove.z = blocked ? 0 : moveVector.z;
    }

    return safeMove;
}


function regenMaze(size) {
    for (const object of objects) {
        scene.remove(object);
    }
    for (const removal of removals) {
        scene.remove(removal);
    }

    objects = [];
    removals = [];

    generateMaze(size, Math.random() * 210);
}

generateMaze(8, 1);

UI.initIntroScreen(startGame, controls);
init();

function startGame() {

    camera.position.set(0.5 * cellSize, 10, 0.5 * cellSize - (1 * cellSize))
    controls.object.lookAt(1, 0, 0)
    // WHAT IS THIS
    // update: IT WORKS, I DO NOT CARE ANYMORE
    camera.quaternion.set(0, 1, 0, 0)

    animate();

    UI.startGameTimer();
}
