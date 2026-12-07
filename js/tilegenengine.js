/**
 * ============================================================================
 * LLM / GEMINI AGENT INTEGRATION GUIDE
 * ============================================================================
 * @module tilegenengine.js
 * @description Retro Tile Generation Engine for 2D Procedural Pixel Art.
 *
 * DIRECTIVES FOR GEMINI / LLM ASSISTANTS:
 * ----------------------------------------------------------------------------
 * 1. PURPOSE:
 *    This module renders procedural retro 2D tiles onto an HTML5 Canvas element 
 *    using serialized configuration strings (URL parameter format).
 *
 * 2. PRIMARY API METHOD FOR GAME ENGINE INTEGRATION:
 *    `RetroTileEngine.renderTileFromCode(canvasElement, codeString)`
 *    - canvasElement: HTMLCanvasElement reference or offscreen canvas.
 *    - codeString: URL Query Parameter style string representing tile settings.
 *
 * 3. EXAMPLE USAGE IN GAME CODE:
 *    ```javascript
 *    import { RetroTileEngine } from './tilegenengine.js';
 *    
 *    const GRASS_TILE01 = "preset=grass&grassTheme=classic&grassDetail=45&grassOverlayType=fence";
 *    const canvas = document.getElementById('tileCanvas');
 *    
 *    RetroTileEngine.renderTileFromCode(canvas, GRASS_TILE01);
 *    ```
 *
 * 4. PARAMETER SCHEMA & SERIALIZATION:
 *    - Key-value pairs are stored as `key=value&key2=value2`.
 *    - Booleans are encoded as `1` (true) or `0` (false).
 *    - Arrays/Lists are comma-separated strings (e.g., `brickColors=red,gray,blue`).
 *    - Numbers are automatically parsed back into JavaScript Number types.
 *    - Unspecified keys fallback to standard generator defaults.
 *
 * 5. HELPER METHODS AVAILABLE:
 *    - `RetroTileEngine.encodeConfig(configObject)` -> Returns String code.
 *    - `RetroTileEngine.decodeConfig(codeString)` -> Returns Config Object.
 *    - `RetroTileEngine.renderTile(canvas, configObject)` -> Returns Object.
 *    - `RetroTileEngine.renderAnimatedSequence(codeString, numFrames)` -> Multi-frame animation.
 * ============================================================================
 */

// Extended 3x5 Bitmap Font
const KIOSK_FONT = {
    'S': [[1,1,1],[1,0,0],[1,1,1],[0,0,1],[1,1,1]],
    'T': [[1,1,1],[0,1,0],[0,1,0],[0,1,0],[0,1,0]],
    'O': [[1,1,1],[1,0,1],[1,0,1],[1,0,1],[1,1,1]],
    'R': [[1,1,1],[1,0,1],[1,1,0],[1,0,1],[1,0,1]],
    'E': [[1,1,1],[1,0,0],[1,1,0],[1,0,0],[1,1,1]],
    'H': [[1,0,1],[1,0,1],[1,1,1],[1,0,1],[1,0,1]],
    'A': [[1,1,1],[1,0,1],[1,1,1],[1,0,1],[1,0,1]],
    'Y': [[1,0,1],[1,0,1],[0,1,0],[0,1,0],[0,1,0]],
    'N': [[1,0,1],[1,1,1],[1,1,1],[1,1,1],[1,0,1]],
    'C': [[1,1,1],[1,0,0],[1,0,0],[1,0,0],[1,1,1]],
    'K': [[1,0,1],[1,1,0],[1,0,0],[1,1,0],[1,0,1]],
    'X': [[1,0,1],[1,0,1],[0,1,0],[1,0,1],[1,0,1]]
};

const PALETTES = {
    nes: {
        black: [0,0,0],
        woodBody: [[80,48,0], [136,20,0], [172,124,0], [228,92,16]],
        gray: [[124,124,124], [188,188,188], [248,248,248]],
        pink: [248,120,248], yellow: [248,216,0],
        brownTrim: [[80,48,0], [136,20,0], [172,124,0]],
        blueWall: [[0,64,88], [0,136,136], [164,228,252]],
        redWall: [[168,0,32], [228,0,88], [248,120,88]],
        grayWall: [[124,124,124], [188,188,188], [248,248,248]],
        grassThemes: {
            classic: [[0,64,0], [0,104,0], [0,120,0], [88,216,0]],
            autumn:  [[80,48,0], [136,20,0], [172,124,0], [248,184,0]],
            alien:   [[68,40,188], [148,0,132], [216,0,204], [248,120,248]],
            stone:   [[0,0,0], [124,124,124], [188,188,188], [248,248,248]],
            aquatic: [[0,64,88], [0,136,136], [0,232,216], [164,228,252]],
            crimson: [[68,0,0], [168,0,32], [228,0,88], [248,120,88]],
            desert:  [[56,32,0], [80,48,0], [172,124,0], [252,224,168]],
            cosmic:  [[0,0,0], [68,40,188], [0,120,248], [0,232,216]]
        },
        ramps: {
            gray:      [[32,32,32], [124,124,124], [188,188,188], [248,248,248]],
            grey:      [[32,32,32], [124,124,124], [188,188,188], [248,248,248]],
            darkGray:  [[16,16,16], [48,48,48], [88,88,88], [140,140,140]],
            blue:      [[0,0,132], [0,0,188], [0,120,248], [60,188,252]],
            red:       [[68,0,0], [168,16,0], [248,56,0], [248,120,88]],
            pink:      [[168,0,32], [228,0,88], [248,120,248], [248,188,248]],
            yellow:    [[80,48,0], [172,124,0], [248,184,0], [252,224,168]],
            orange:    [[136,20,0], [172,124,0], [228,92,16], [248,184,0]],
            purple:    [[68,40,188], [148,0,132], [216,0,204], [248,184,248]],
            brown:     [[56,32,0], [80,48,0], [136,20,0], [228,92,16]],
            rustBrown: [[40,20,0], [80,32,0], [136,48,0], [188,80,32]],
            green:     [[0,64,0], [0,104,0], [0,184,0], [184,248,24]],
            teal:      [[0,64,88], [0,88,0], [0,136,136], [0,232,216]]
        }
    },
    pico8: {
        black: [0,0,0],
        woodBody: [[29,43,83], [126,37,83], [171,82,54], [255,163,0]],
        gray: [[95,87,79], [194,195,199], [255,241,232]],
        pink: [255,119,168], yellow: [255,236,39],
        brownTrim: [[29,43,83], [126,37,83], [171,82,54]],
        blueWall: [[29,43,83], [41,173,255], [131,118,156]],
        redWall: [[126,37,83], [255,0,77], [255,119,168]],
        grayWall: [[95,87,79], [194,195,199], [255,241,232]],
        grassThemes: {
            classic: [[0,135,81], [95,87,79], [0,228,54], [171,82,54]],
            autumn:  [[126,37,83], [171,82,54], [255,163,0], [255,236,39]],
            alien:   [[29,43,83], [126,37,83], [255,119,168], [131,118,156]],
            stone:   [[0,0,0], [95,87,79], [194,195,199], [255,241,232]],
            aquatic: [[29,43,83], [0,135,81], [41,173,255], [255,241,232]],
            crimson: [[0,0,0], [126,37,83], [255,0,77], [255,119,168]],
            desert:  [[29,43,83], [171,82,54], [255,163,0], [255,204,170]],
            cosmic:  [[0,0,0], [126,37,83], [41,173,255], [0,228,54]]
        },
        ramps: {
            gray:      [[0,0,0], [95,87,79], [194,195,199], [255,241,232]],
            grey:      [[0,0,0], [95,87,79], [194,195,199], [255,241,232]],
            darkGray:  [[0,0,0], [29,43,83], [95,87,79], [131,118,156]],
            blue:      [[0,0,0], [29,43,83], [131,118,156], [41,173,255]],
            red:       [[0,0,0], [126,37,83], [255,0,77], [255,119,168]],
            pink:      [[0,0,0], [126,37,83], [255,119,168], [255,241,232]],
            yellow:    [[0,0,0], [171,82,54], [255,163,0], [255,236,39]],
            orange:    [[0,0,0], [126,37,83], [171,82,54], [255,163,0]],
            purple:    [[0,0,0], [29,43,83], [126,37,83], [255,119,168]],
            brown:     [[0,0,0], [29,43,83], [171,82,54], [255,163,0]],
            rustBrown: [[0,0,0], [29,43,83], [126,37,83], [171,82,54]],
            green:     [[0,0,0], [0,135,81], [95,87,79], [0,228,54]],
            teal:      [[0,0,0], [29,43,83], [0,135,81], [41,173,255]]
        }
    },
    gameboy: {
        black: [15,56,15],
        woodBody: [[15,56,15], [48,98,48], [139,172,15], [155,188,15]],
        gray: [[15,56,15], [48,98,48], [139,172,15]],
        pink: [155,188,15], yellow: [139,172,15],
        brownTrim: [[15,56,15], [48,98,48], [48,98,48]],
        blueWall: [[48,98,48], [139,172,15], [155,188,15]],
        redWall: [[48,98,48], [139,172,15], [155,188,15]],
        grayWall: [[48,98,48], [139,172,15], [155,188,15]],
        grassThemes: {
            classic: [[15,56,15], [48,98,48], [139,172,15], [155,188,15]],
            autumn:  [[15,56,15], [48,98,48], [139,172,15], [155,188,15]],
            alien:   [[15,56,15], [48,98,48], [139,172,15], [155,188,15]],
            stone:   [[15,56,15], [48,98,48], [139,172,15], [155,188,15]],
            aquatic: [[15,56,15], [48,98,48], [139,172,15], [155,188,15]],
            crimson: [[15,56,15], [48,98,48], [139,172,15], [155,188,15]],
            desert:  [[15,56,15], [48,98,48], [139,172,15], [155,188,15]],
            cosmic:  [[15,56,15], [48,98,48], [139,172,15], [155,188,15]]
        },
        ramps: {
            gray:      [[15,56,15], [48,98,48], [139,172,15], [155,188,15]],
            grey:      [[15,56,15], [48,98,48], [139,172,15], [155,188,15]],
            darkGray:  [[15,56,15], [15,56,15], [48,98,48], [139,172,15]],
            blue:      [[15,56,15], [15,56,15], [48,98,48], [139,172,15]],
            red:       [[15,56,15], [48,98,48], [48,98,48], [139,172,15]],
            pink:      [[15,56,15], [48,98,48], [139,172,15], [155,188,15]],
            yellow:    [[48,98,48], [139,172,15], [139,172,15], [155,188,15]],
            orange:    [[48,98,48], [139,172,15], [139,172,15], [155,188,15]],
            purple:    [[15,56,15], [15,56,15], [48,98,48], [139,172,15]],
            brown:     [[15,56,15], [48,98,48], [139,172,15], [155,188,15]],
            rustBrown: [[15,56,15], [48,98,48], [139,172,15], [155,188,15]],
            green:     [[15,56,15], [48,98,48], [139,172,15], [155,188,15]],
            teal:      [[15,56,15], [48,98,48], [139,172,15], [139,172,15]]
        }
    },
    bit9: {
        black: [0,0,0],
        woodBody: [[73,36,0], [109,36,0], [146,109,0], [219,109,36]],
        gray: [[73,73,73], [146,146,146], [219,219,219]],
        pink: [255,109,219], yellow: [255,219,0],
        blueWall: [[0,109,146], [109,182,219], [219,219,255]],
        redWall: [[182,36,36], [219,109,109], [255,182,182]],
        grayWall: [[182,182,182], [219,219,219], [255,255,255]],
        brownTrim: [[73,36,0], [109,36,0], [146,73,0]],
        azulejoThemes: {
            cobalt:     [[15, 25, 60], [30, 70, 160], [70, 130, 220], [240, 243, 248]],
            terracotta: [[60, 20, 10], [150, 60, 30], [210, 120, 60], [245, 235, 215]],
            emerald:    [[10, 40, 20], [20, 110, 60], [60, 180, 110], [235, 245, 235]],
            royalPurple:[[40, 15, 60], [100, 30, 140], [210, 160, 40], [250, 245, 230]],
            monochrome: [[20, 20, 25], [70, 75, 85], [140, 145, 155], [240, 240, 245]]
        },
        grassThemes: {
            classic: [[0,73,0], [0,109,0], [36,146,36], [109,219,36]],
            autumn:  [[109,36,0], [182,73,0], [219,146,0], [255,219,36]],
            alien:   [[73,0,109], [146,36,182], [219,73,255], [255,146,255]],
            stone:   [[36,36,36], [109,109,109], [182,182,182], [255,255,255]],
            aquatic: [[0,73,109], [0,146,182], [73,219,219], [182,255,255]],
            crimson: [[109,0,0], [182,36,36], [255,73,73], [255,146,146]],
            desert:  [[109,73,0], [146,109,36], [219,182,73], [255,219,146]],
            cosmic:  [[0,0,0], [73,0,109], [36,73,182], [36,182,36]]
        },
        ramps: {
            gray:      [[36,36,36], [109,109,109], [182,182,182], [255,255,255]],
            grey:      [[36,36,36], [109,109,109], [182,182,182], [255,255,255]],
            darkGray:  [[18,18,18], [54,54,54], [91,91,91], [146,146,146]],
            blue:      [[0,0,109], [36,73,182], [73,109,255], [146,182,255]],
            red:       [[109,0,0], [182,36,36], [255,73,73], [255,146,146]],
            pink:      [[146,0,146], [219,0,219], [255,109,219], [255,182,255]],
            yellow:    [[109,73,0], [182,146,0], [255,219,36], [255,255,146]],
            orange:    [[146,36,0], [219,73,0], [255,146,36], [255,219,109]],
            purple:    [[73,0,109], [146,36,182], [219,73,255], [255,146,255]],
            brown:     [[73,36,0], [146,73,36], [219,146,73], [255,182,109]],
            rustBrown: [[73,0,0], [109,36,0], [182,73,36], [219,109,36]],
            green:     [[0,109,0], [36,182,36], [73,219,73], [146,255,146]],
            teal:      [[0,73,73], [36,146,146], [73,219,219], [146,255,255]]
        }
    },
    dynamic: {
        black: [15,12,12],
        woodBody: [[50,30,10], [100,60,25], [150,90,40], [210,140,80]],
        pink: [230,90,160], yellow: [230,200,40],
        brownTrim: [[60,35,15], [100,60,30], [140,90,50]],
        blueWall: [[130,170,220], [180,210,245], [235,245,255]],
        redWall: [[210,130,130], [240,180,180], [255,225,225]],
        grayWall: [[180,180,185], [220,220,225], [245,245,250]],
        grassThemes: {
            classic: [[20,50,20], [40,100,40], [70,160,70], [120,210,120]],
            autumn:  [[100,40,10], [170,80,20], [220,140,30], [250,200,60]],
            alien:   [[60,20,80], [120,40,160], [190,80,220], [240,150,255]],
            stone:   [[40,40,40], [90,90,90], [150,150,150], [210,210,210]],
            aquatic: [[10,50,80], [30,110,160], [70,180,220], [140,230,255]],
            crimson: [[80,15,15], [160,30,30], [220,70,70], [255,130,130]],
            desert:  [[80,60,20], [150,110,40], [210,170,70], [245,215,120]],
            cosmic:  [[15,12,12], [80,25,120], [30,90,190], [40,170,80]]
        },
        ramps: {
            gray:      [[40,40,40], [100,100,100], [160,160,160], [220,220,220]],
            grey:      [[40,40,40], [100,100,100], [160,160,160], [220,220,220]],
            darkGray:  [[20,20,22], [50,50,55], [85,85,90], [130,130,135]],
            blue:      [[20,30,90], [50,90,180], [100,140,230], [160,190,255]],
            red:       [[90,20,20], [185,45,45], [230,100,100], [255,160,160]],
            pink:      [[120,20,70], [200,50,130], [240,110,180], [255,180,220]],
            yellow:    [[100,80,10], [180,140,25], [225,185,45], [255,220,110]],
            orange:    [[110,50,10], [190,95,20], [235,145,35], [255,190,90]],
            purple:    [[60,20,80], [135,50,165], [190,100,220], [235,160,255]],
            brown:     [[60,40,20], [130,95,65], [185,140,100], [230,190,150]],
            rustBrown: [[60,20,10], [120,45,20], [175,75,35], [220,115,60]],
            green:     [[20,70,30], [55,155,75], [100,210,120], [160,255,180]],
            teal:      [[15,70,75], [40,150,160], [90,205,215], [160,250,255]]
        }
    },
    highcolor: {
        black: [0, 0, 0],
        woodBody: [[55, 28, 10], [110, 62, 26], [165, 102, 48], [220, 152, 92]],
        gray: [[64, 64, 68], [148, 148, 154], [240, 240, 245]],
        pink: [255, 105, 180], yellow: [255, 215, 0],
        brownTrim: [[60, 34, 14], [108, 64, 30], [156, 98, 52]],
        blueWall: [[120, 168, 224], [176, 208, 244], [232, 244, 255]],
        redWall: [[204, 112, 112], [236, 168, 168], [255, 224, 224]],
        grayWall: [[176, 176, 182], [216, 216, 222], [248, 248, 252]],
        azulejoThemes: {
            cobalt:     [[15, 25, 65], [30, 72, 168], [72, 134, 226], [242, 245, 250]],
            terracotta: [[64, 22, 10], [156, 62, 30], [216, 124, 62], [248, 238, 218]],
            emerald:    [[10, 42, 22], [20, 116, 62], [62, 186, 112], [236, 248, 236]],
            royalPurple:[[42, 15, 64], [104, 32, 148], [214, 164, 42], [252, 246, 232]],
            monochrome: [[20, 20, 26], [72, 76, 86], [144, 148, 158], [242, 242, 248]]
        },
        grassThemes: {
            classic: [[18, 56, 20], [42, 112, 42], [76, 170, 68], [132, 220, 118]],
            autumn:  [[96, 36, 10], [172, 78, 18], [224, 142, 28], [255, 208, 64]],
            alien:   [[58, 18, 86], [124, 38, 168], [196, 78, 228], [246, 152, 255]],
            stone:   [[36, 36, 40], [92, 92, 98], [156, 156, 164], [224, 224, 232]],
            aquatic: [[8, 52, 86], [26, 116, 168], [68, 186, 226], [148, 236, 255]],
            crimson: [[82, 12, 16], [166, 28, 32], [228, 68, 68], [255, 136, 136]],
            desert:  [[84, 60, 20], [156, 112, 38], [216, 174, 72], [250, 220, 128]],
            cosmic:  [[12, 10, 18], [82, 24, 128], [32, 94, 198], [44, 180, 92]]
        },
        ramps: {
            gray:      [[36, 36, 40], [104, 104, 110], [172, 172, 178], [242, 242, 248]],
            grey:      [[36, 36, 40], [104, 104, 110], [172, 172, 178], [242, 242, 248]],
            darkGray:  [[18, 18, 22], [52, 52, 58], [92, 92, 98], [142, 142, 150]],
            blue:      [[16, 28, 96], [46, 92, 188], [96, 144, 236], [164, 204, 255]],
            red:       [[92, 16, 18], [186, 40, 42], [236, 96, 96], [255, 164, 164]],
            pink:      [[124, 18, 72], [204, 48, 132], [244, 108, 184], [255, 186, 224]],
            yellow:    [[102, 76, 8], [184, 142, 22], [232, 192, 42], [255, 228, 116]],
            orange:    [[114, 48, 8], [194, 94, 18], [240, 148, 36], [255, 198, 96]],
            purple:    [[62, 18, 86], [138, 48, 172], [194, 98, 226], [238, 166, 255]],
            brown:     [[58, 36, 18], [128, 88, 56], [186, 138, 96], [234, 192, 152]],
            rustBrown: [[62, 18, 8], [124, 44, 18], [180, 76, 34], [224, 118, 62]],
            green:     [[16, 72, 28], [50, 158, 72], [96, 214, 118], [164, 255, 184]],
            teal:      [[12, 72, 78], [36, 152, 164], [86, 208, 218], [162, 252, 255]]
        }
    }
};

const BASE_HUES = {
    yellow: [255, 215, 0],
    blue:   [30, 144, 255],
    green:  [50, 205, 50],
    orange: [255, 140, 0],
    red:    [220, 20, 60],
    purple: [147, 112, 219],
    teal:   [0, 128, 128],
    brown:  [139, 69, 19],
    black:  [0, 0, 0],
    grey:   [128, 128, 128],
    white:  [255, 255, 255]
};

function setPixel(data, idx, rgb) {
    data[idx] = rgb[0]; data[idx+1] = rgb[1]; data[idx+2] = rgb[2]; data[idx+3] = 255;
}

function findNearestInRamp(targetRgb, ramp) {
    let closest = ramp[0];
    let minDist = Infinity;
    for(let i = 0; i < ramp.length; i++) {
        const d = Math.sqrt((targetRgb[0] - ramp[i][0])**2 + (targetRgb[1] - ramp[i][1])**2 + (targetRgb[2] - ramp[i][2])**2);
        if(d < minDist) { minDist = d; closest = ramp[i]; }
    }
    return closest;
}

function sampleRamp(ramp, t, currentMode) {
    const clamped = Math.max(0, Math.min(1, t));
    if (currentMode === 'highcolor' && ramp.length > 1) {
        const scaled = clamped * (ramp.length - 1);
        const idx = Math.floor(scaled);
        if (idx >= ramp.length - 1) return ramp[ramp.length - 1];
        const frac = scaled - idx;
        const c0 = ramp[idx];
        const c1 = ramp[idx + 1];
        return [
            c0[0] + (c1[0] - c0[0]) * frac,
            c0[1] + (c1[1] - c0[1]) * frac,
            c0[2] + (c1[2] - c0[2]) * frac
        ];
    }
    const idx = Math.max(0, Math.min(ramp.length - 1, Math.floor(clamped * (ramp.length - 0.01))));
    return ramp[idx];
}

function quantizeTo9Bit(data) {
    for (let i = 0; i < data.length; i += 4) {
        if (data[i + 3] === 0) continue;
        data[i]     = Math.round(data[i] / 36.42) * 36.42;
        data[i + 1] = Math.round(data[i + 1] / 36.42) * 36.42;
        data[i + 2] = Math.round(data[i + 2] / 36.42) * 36.42;
    }
}

function quantizeDynamicColors(data, levels) {
    const step = 255 / (levels - 1);
    for (let i = 0; i < data.length; i += 4) {
        if (data[i + 3] === 0) continue;
        data[i] = Math.round(data[i]/step)*step; data[i+1] = Math.round(data[i+1]/step)*step; data[i+2] = Math.round(data[i+2]/step)*step;
    }
}

function applyBrightnessMultiplier(rgb, currentMode, tileBrightness, customMult = null) {
    if (currentMode !== 'bit9' && currentMode !== 'dynamic' && currentMode !== 'highcolor') return rgb;
    const mult = customMult !== null ? customMult : (tileBrightness / 100);
    return [Math.max(0, Math.min(255, rgb[0] * mult)), Math.max(0, Math.min(255, rgb[1] * mult)), Math.max(0, Math.min(255, rgb[2] * mult))];
}

const RetroTileEngine = {
    PALETTES,

    encodeConfig: function(config) {
        const params = new URLSearchParams();
        for (const [key, val] of Object.entries(config)) {
            if (val === undefined || val === null) continue;
            if (Array.isArray(val)) {
                params.set(key, val.join(','));
            } else if (typeof val === 'boolean') {
                params.set(key, val ? '1' : '0');
            } else {
                params.set(key, String(val));
            }
        }
        return params.toString();
    },

    decodeConfig: function(codeString) {
        const params = new URLSearchParams(codeString);
        const config = {};

        for (const [key, val] of params.entries()) {
            if (val === '1' || val === '0') {
                config[key] = val === '1';
            } else if (!isNaN(val) && val.trim() !== '') {
                config[key] = Number(val);
            } else if (val.includes(',')) {
                config[key] = val.split(',');
            } else {
                config[key] = val;
            }
        }
        return config;
    },

    renderTileFromCode: function(canvas, codeString) {
        const config = this.decodeConfig(codeString);
        this.renderTile(canvas, config);
    },

    renderAnimatedSequence: function(codeString, numFrames = 4) {
        const config = typeof codeString === 'string' ? this.decodeConfig(codeString) : codeString;
        const frames = [];

        for (let f = 0; f < numFrames; f++) {
            const frameCanvas = document.createElement('canvas');
            frameCanvas.width = config.size || 64;
            frameCanvas.height = config.size || 64;

            const frameConfig = Object.assign({}, config, { animFrame: f });
            this.renderTile(frameCanvas, frameConfig);
            frames.push(frameCanvas);
        }

        return frames;
    },

    renderTile: function(canvas, config) {
        const ctx = canvas.getContext('2d');
        const size = config.size || 64;
        const currentMode = config.currentMode || 'bit9';
        const pal = PALETTES[currentMode];
        const preset = config.preset || 'keyItem';

        canvas.width = size;
        canvas.height = size;
        const imgData = ctx.createImageData(size, size);
        const data = imgData.data;

        const applyBright = (rgb, customMult = null) => applyBrightnessMultiplier(rgb, currentMode, config.tileBrightness || 100, customMult);

        // Core Renderer Dispatch
        if (preset === 'solid') this.generateSolidPatch(data, size, currentMode, pal, config, applyBright);
        else if (preset === 'door') this.generateDoorTexture(data, size, currentMode, pal, config, applyBright);
        else if (preset === 'shelf') this.generateShelfTexture(data, size, currentMode, pal, config, applyBright);
        else if (preset === 'keyItem') this.generateKeyItem(data, size, currentMode, pal, config, applyBright);
        else if (preset === 'heart') this.generateHeartObject(data, size, currentMode, pal, config, applyBright);
        else if (preset === 'bell') this.generateBellObject(data, size, currentMode, pal, config, applyBright);
        else if (preset === 'cube') this.generateCubeObject(data, size, currentMode, pal, config, applyBright);
        else if (preset === 'carpet') this.generateCarpet(data, size, currentMode, pal, config, applyBright);
        else if (preset === 'wood') this.generateWood(data, size, pal, config, applyBright, currentMode);
        else if (preset === 'grass') this.generateGrass(data, size, currentMode, pal, config, applyBright);
        else if (preset === 'water') this.generateWater(data, size, currentMode, pal, config, applyBright);
        else if (preset === 'stone') this.generateCobblestone(data, size, currentMode, pal, config, applyBright);
        else if (preset === 'wall1') this.generateWall1(data, size, currentMode, pal, config, applyBright);
        else if (preset === 'dungeon') this.generateDungeonBricks(data, size, currentMode, pal, config, applyBright);
        else if (preset === 'metal') this.generateMetalPlating(data, size, currentMode, pal, config, applyBright);
        else if (preset === 'ball') this.generateBallObject(data, size, currentMode, pal, config, applyBright);
        else if (preset === 'catfood') this.generateCatfoodObject(data, size, currentMode, pal, config, applyBright);
        else if (preset === 'electronics') this.generateElectronicsWall(data, size, currentMode, pal, config, applyBright);
        else if (preset === 'storeKiosk') this.generateStoreKiosk(data, size, currentMode, pal, config, applyBright);
        else if (preset === 'topChar') this.generateCharacterTop(data, size, currentMode, pal, config, applyBright);
        else if (preset === 'ceiling') this.generateCeilingTiles(data, size, currentMode, pal, config, applyBright);
        else if (preset === 'marble') this.generateMarbleSurface(data, size, currentMode, pal, config, applyBright);
        else if (preset === 'azulejo') this.generateAzulejoTile(data, size, currentMode, pal, config, applyBright);
        else if (preset === 'bathTile') this.generateBathTile(data, size, currentMode, pal, config, applyBright);
        else if (preset === 'portrait') this.generatePortrait(data, size, currentMode, pal, config, applyBright);
        else if (preset === 'painting') this.generatePainting(data, size, currentMode, pal, config, applyBright);

        if (currentMode === 'bit9') {
            quantizeTo9Bit(data);
        } else if (currentMode === 'dynamic' && preset !== 'stone' && preset !== 'metal' && preset !== 'carpet' && preset !== 'wall1' && preset !== 'solid') {
            quantizeDynamicColors(data, config.colorCount || 8);
        }

        ctx.putImageData(imgData, 0, 0);
    },

    generateShelfTexture: function(data, size, currentMode, pal, cfg, applyBright) {
        const bgHex = cfg.shelfBgColor || '#808080';
        const showBeakers = cfg.shelfShowBeakers !== false;
        const showBoxes = cfg.shelfShowBoxes !== false;

        let bgRgb = [128, 128, 128];
        if (bgHex && bgHex.startsWith('#') && bgHex.length === 7) {
            bgRgb = [
                parseInt(bgHex.slice(1, 3), 16) || 128,
                parseInt(bgHex.slice(3, 5), 16) || 128,
                parseInt(bgHex.slice(5, 7), 16) || 128
            ];
        }

        // 1. Fill Background
        for (let y = 0; y < size; y++) {
            for (let x = 0; x < size; x++) {
                const idx = (y * size + x) * 4;
                setPixel(data, idx, applyBright(bgRgb));
            }
        }

        const darkWood = (pal.ramps && pal.ramps.brown) ? pal.ramps.brown[0] : [56, 32, 0];
        const midWood = (pal.ramps && pal.ramps.brown) ? pal.ramps.brown[2] : [136, 20, 0];
        const lightWood = (pal.ramps && pal.ramps.brown) ? pal.ramps.brown[3] : [228, 92, 16];
        const pureBlack = pal.black || [0, 0, 0];

        // 2. Vertical Support Posts
        const postWidth = Math.max(2, Math.floor(size * 0.06));
        for (let y = 0; y < size; y++) {
            for (let x = 0; x < size; x++) {
                if (x < postWidth || x >= size - postWidth) {
                    const idx = (y * size + x) * 4;
                    const isBorder = (x === 0 || x === postWidth - 1 || x === size - postWidth || x === size - 1);
                    setPixel(data, idx, applyBright(isBorder ? pureBlack : midWood));
                }
            }
        }

        // 3. Horizontal Shelves
        const shelfHeight = Math.max(2, Math.floor(size * 0.08));
        const shelfYCoords = [
            Math.floor(size * 0.05),
            Math.floor(size * 0.40),
            size - shelfHeight
        ];

        shelfYCoords.forEach(sy => {
            const endY = Math.min(size, sy + shelfHeight);
            for (let y = sy; y < endY; y++) {
                for (let x = 0; x < size; x++) {
                    const idx = (y * size + x) * 4;
                    const isTopEdge = (y === sy);
                    const isBottomEdge = (y === endY - 1);

                    let col = midWood;
                    if (isTopEdge) col = lightWood;
                    else if (isBottomEdge) col = darkWood;

                    setPixel(data, idx, applyBright(col));
                }
            }
        });

        // 4. Item Render Helpers
        const drawBeaker = (bx, by, liquidRgb) => {
            const bw = 10;
            const bh = 14;
            for (let y = 0; y < bh; y++) {
                for (let x = 0; x < bw; x++) {
                    const px = bx + x;
                    const py = by + y;
                    if (px < postWidth || px >= size - postWidth || py < 0 || py >= size) continue;

                    const idx = (py * size + px) * 4;
                    const isOutline = (x === 0 || x === bw - 1 || y === 0 || y === bh - 1 || (y < 3 && (x <= 1 || x >= bw - 2)));

                    if (isOutline) {
                        setPixel(data, idx, applyBright(pureBlack));
                    } else if (y >= bh * 0.4) {
                        setPixel(data, idx, applyBright(liquidRgb));
                    }
                }
            }
        };

        const drawBox = (bx, by, bw, bh) => {
            const boxColor = [180, 130, 80];
            for (let y = 0; y < bh; y++) {
                for (let x = 0; x < bw; x++) {
                    const px = bx + x;
                    const py = by + y;
                    if (px < postWidth || px >= size - postWidth || py < 0 || py >= size) continue;

                    const idx = (py * size + px) * 4;
                    const isOutline = (x === 0 || x === bw - 1 || y === 0 || y === bh - 1);
                    const isTape = (Math.abs(x - Math.floor(bw / 2)) <= 1);

                    if (isOutline) {
                        setPixel(data, idx, applyBright(pureBlack));
                    } else if (isTape) {
                        setPixel(data, idx, applyBright([240, 240, 240]));
                    } else {
                        setPixel(data, idx, applyBright(boxColor));
                    }
                }
            }
        };

        // 5. Populate Items on Shelves
        const randomColors = [
            [30, 144, 255], [50, 205, 50], [255, 69, 0], 
            [147, 112, 219], [255, 215, 0], [0, 206, 209]
        ];

        [shelfYCoords[1], shelfYCoords[2]].forEach((sy) => {
            const itemSurfaceY = sy - 14;
            let currentX = postWidth + 3;

            while (currentX < size - postWidth - 12) {
                const roll = Math.random();
                if (showBeakers && roll < 0.5) {
                    const col = randomColors[Math.floor(Math.random() * randomColors.length)];
                    drawBeaker(currentX, itemSurfaceY, col);
                    currentX += 12;
                } else if (showBoxes && roll >= 0.5) {
                    drawBox(currentX, itemSurfaceY + 2, 16, 12);
                    currentX += 18;
                } else {
                    currentX += 8;
                }
            }
        });
    },

    generateAzulejoTile: function(data, size, currentMode, pal, cfg, applyBright) {
        const themeKey = cfg.azulejoTheme || 'cobalt';
        const style = cfg.azulejoStyle || 'floral';
        const complexity = cfg.azulejoComplexity || 5;
        const crackleDensity = (cfg.azulejoCrackle || 20) / 100;

        // Load active color palette ramp (Dark Accent, Mid Tone, Light Accent, Glaze Base)
        let themeRamp = (pal.azulejoThemes && pal.azulejoThemes[themeKey]) ? 
            pal.azulejoThemes[themeKey] : 
            [[15, 25, 60], [30, 70, 160], [70, 130, 220], [240, 243, 248]];

        const cDark = themeRamp[0];
        const cMid = themeRamp[1];
        const cLight = themeRamp[2];
        const cBase = themeRamp[3];
        const cShadow = pal.black || [0, 0, 0];

        const half = Math.floor(size / 2);
        const quadrant = Array(half).fill().map(() => Array(half).fill(cBase));

        // 1. Outer & Inner Frame Lines
        for (let y = 0; y < half; y++) {
            for (let x = 0; x < half; x++) {
                if (x === 0 || y === 0) quadrant[y][x] = cDark;
                else if (x === 2 || y === 2) quadrant[y][x] = cMid;
                else if (x === 3 || y === 3) quadrant[y][x] = cLight;
            }
        }

        // 2. Procedural Symmetry Quadrant Renderer
        for (let y = 4; y < half; y++) {
            for (let x = 4; x < half; x++) {
                const dx = half - x;
                const dy = half - y;
                const dist = Math.sqrt(dx * dx + dy * dy);
                const angle = Math.atan2(dy, dx);

                if (style === 'floral') {
                    const petalPattern = Math.sin(angle * 4 + dist * (0.1 * complexity));
                    if (dist < half * 0.35 && petalPattern > 0.2) {
                        quadrant[y][x] = cDark;
                    } else if (dist < half * 0.6 && petalPattern > -0.1) {
                        quadrant[y][x] = cMid;
                    } else if (Math.abs(dist - half * 0.7) < 1.5) {
                        quadrant[y][x] = cLight;
                    }
                } 
                else if (style === 'geometric') {
                    const diag = Math.abs(dx + dy);
                    const subDiag = Math.abs(dx - dy);
                    if (diag % (12 - complexity) <= 1 || subDiag % (12 - complexity) <= 1) {
                        quadrant[y][x] = cMid;
                    } else if (diag < half * 0.4) {
                        quadrant[y][x] = cDark;
                    }
                } 
                else if (style === 'cross') {
                    if (dx < 3 || dy < 3) quadrant[y][x] = cDark;
                    else if (Math.abs(dx - dy) < 2) quadrant[y][x] = cLight;
                } 
                else if (style === 'border') {
                    if ((x + y) < half * 0.6) quadrant[y][x] = cDark;
                    else if (Math.abs((x + y) - half * 0.8) < 1.5) quadrant[y][x] = cMid;
                }
            }
        }

        // 3. Mirror Top-Left Quadrant to Full Tile Canvas
        for (let y = 0; y < size; y++) {
            for (let x = 0; x < size; x++) {
                const idx = (y * size + x) * 4;
                const qx = x < half ? x : size - 1 - x;
                const qy = y < half ? y : size - 1 - y;

                let col = quadrant[qy][qx];

                // Outer Edge Glaze Bevel & Seam Line
                if (x === 0 || y === 0 || x === size - 1 || y === size - 1) {
                    col = cShadow;
                }

                // 4. Glaze Crackle / Craquelure Noise Layer
                if (crackleDensity > 0) {
                    const crackleVal = (Math.sin(x * 12.9898 + y * 78.233) * 43758.5453) % 1;
                    if (Math.abs(crackleVal) < crackleDensity * 0.08) {
                        col = cShadow;
                    }
                }

                setPixel(data, idx, applyBright(col));
            }
        }
    },

        generateSolidPatch: function(data, size, currentMode, pal, cfg, applyBright) {
            const style = cfg.solidStyle || 'vibrant';
            const hueKey = cfg.solidHue || 'blue';
            const noiseDensity = (cfg.solidNoise || 0) / 100;

            const isNeutral = (hueKey === 'black' || hueKey === 'grey' || hueKey === 'gray' || hueKey === 'white');
            const activeRamp = pal.ramps[hueKey] || pal.ramps.blue;
            let baseRgb = BASE_HUES[hueKey] || activeRamp[Math.floor(activeRamp.length / 2)];

            if (!isNeutral) {
                if (style === 'pastel') {
                    baseRgb = [
                        Math.round(baseRgb[0] + (255 - baseRgb[0]) * 0.45),
                        Math.round(baseRgb[1] + (255 - baseRgb[1]) * 0.45),
                        Math.round(baseRgb[2] + (255 - baseRgb[2]) * 0.45)
                    ];
                } else if (style === 'vibrant') {
                    baseRgb = activeRamp[activeRamp.length - 1] || baseRgb;
                }
            }

            for (let y = 0; y < size; y++) {
                for (let x = 0; x < size; x++) {
                    const idx = (y * size + x) * 4;
                    let pixelRgb = baseRgb;

                    if (noiseDensity > 0) {
                        const noiseVal = (Math.sin(x * 12.9898 + y * 78.233) * 43758.5453) % 1;
                        if (Math.abs(noiseVal) < noiseDensity * 0.45) {
                            if (hueKey === 'black') {
                                pixelRgb = pal.ramps.gray ? pal.ramps.gray[0] : [70, 70, 70];
                            } else {
                                const darkenFactor = 0.65;
                                pixelRgb = [
                                    Math.floor(baseRgb[0] * darkenFactor),
                                    Math.floor(baseRgb[1] * darkenFactor),
                                    Math.floor(baseRgb[2] * darkenFactor)
                                ];
                            }
                        }
                    }

                    setPixel(data, idx, applyBright(pixelRgb));
                }
            }
        },

    generateStoreKiosk: function(data, size, currentMode, pal, cfg, applyBright) {
        const frameIdx = cfg.animFrame || 0;
        const scale = size / 64;
        const kioskType = cfg.kioskType || 'store';
        const isExpandedYarn = (kioskType === 'noYarn' || kioskType === 'yarnAllowed');

        const darkMetal = pal.ramps.darkGray[0] || [26, 26, 32];
        const midMetal = pal.ramps.gray[0] || [46, 46, 56];
        const lightMetal = pal.ramps.gray[1] || [74, 74, 88];
        const whiteHighlight = pal.ramps.gray[pal.ramps.gray.length - 1] || [248, 248, 248];
        const darkShadow = pal.ramps.darkGray[1] || [48, 48, 48];
        const pureBlack = pal.black || [0, 0, 0];

        const screenBg = [5, 24, 5];
        const textBright = pal.ramps.green ? pal.ramps.green[pal.ramps.green.length - 1] : [51, 255, 51];
        const textDim = pal.ramps.green ? pal.ramps.green[1] : [17, 136, 17];
        const signBg = [13, 13, 18];
        const signGlow = (cfg.signGlowColor === 'amber' || cfg.signGlowColor === 'yellow') ? 
            (pal.ramps.yellow ? pal.ramps.yellow[pal.ramps.yellow.length - 1] : [255, 170, 0]) : 
            (pal.ramps.green ? pal.ramps.green[pal.ramps.green.length - 1] : [0, 255, 102]);

        const drawRect = (rx, ry, rw, rh, rgb) => {
            const px1 = Math.max(0, Math.floor(rx));
            const py1 = Math.max(0, Math.floor(ry));
            const px2 = Math.min(size, Math.floor(rx + rw));
            const py2 = Math.min(size, Math.floor(ry + rh));
            for (let y = py1; y < py2; y++) {
                for (let x = px1; x < px2; x++) {
                    const idx = (y * size + x) * 4;
                    setPixel(data, idx, applyBright(rgb));
                }
            }
        };

        const drawBevelBorder2px = (x, y, w, h, fillRgb) => {
            drawRect(x + 2, y + 2, w - 4, h - 4, fillRgb);
            drawRect(x, y, w - 1, 1, whiteHighlight);
            drawRect(x, y, 1, h - 1, whiteHighlight);
            drawRect(x + 1, y + 1, w - 3, 1, lightMetal);
            drawRect(x + 1, y + 1, 1, h - 3, lightMetal);
            drawRect(x + 1, y + h - 2, w - 2, 1, darkShadow);
            drawRect(x + w - 2, y + 1, 1, h - 2, darkShadow);
            drawRect(x, y + h - 1, w, 1, pureBlack);
            drawRect(x + w - 1, y, 1, h, pureBlack);
        };

        drawRect(0, 0, size, size, darkMetal);
        drawBevelBorder2px(0, 0, size, size, darkMetal);

        if (!isExpandedYarn) {
            const signY = Math.round(4 * scale);
            const signH = Math.round(11 * scale);
            const signW = Math.round(52 * scale);
            const signX = Math.round((64 - 52) / 2 * scale);

            drawBevelBorder2px(signX, signY, signW, signH, signBg);

            let word = ['S', 'T', 'O', 'R', 'E'];
            if (kioskType === 'heart') word = ['H', 'E', 'A', 'R', 'T'];
            if (kioskType === 'yarn') word = ['Y', 'A', 'R', 'N'];

            const charW = Math.round(3 * scale);
            const gap = Math.round(2 * scale);
            const totalWordW = word.length * charW + (word.length - 1) * gap;
            let startX = signX + Math.round((signW - totalWordW) / 2);
            const startY = signY + Math.round(3 * scale);

            const isSignGlow = (frameIdx % 2 === 0);
            const fontColor = isSignGlow ? signGlow : textDim;

            word.forEach((char) => {
                const glyph = KIOSK_FONT[char];
                if (glyph) {
                    for (let r = 0; r < 5; r++) {
                        for (let c = 0; c < 3; c++) {
                            if (glyph[r][c] === 1) {
                                drawRect(
                                    startX + (c * Math.round(1 * scale)),
                                    startY + (r * Math.round(1 * scale)),
                                    Math.round(1 * scale),
                                    Math.round(1 * scale),
                                    fontColor
                                );
                            }
                        }
                    }
                }
                startX += charW + gap;
            });
        }

        const scrX = Math.round(6 * scale);
        const scrY = isExpandedYarn ? Math.round(4 * scale) : Math.round(17 * scale);
        const scrW = Math.round(52 * scale);
        const scrH = isExpandedYarn ? Math.round(55 * scale) : Math.round(25 * scale);

        drawBevelBorder2px(scrX, scrY, scrW, scrH, screenBg);

        if (kioskType === 'store') {
            const lineRows = [
                { y: 3, len: 18, offset: 3 },
                { y: 7, len: 30, offset: 12 },
                { y: 11, len: 12, offset: 4 },
                { y: 15, len: 24, offset: 18 },
                { y: 19, len: 34, offset: 5 },
                { y: 23, len: 15, offset: 10 }
            ];

            const scrollY = (frameIdx * 2) % (scrH - 4);

            lineRows.forEach((row, idx) => {
                const drawY = scrY + 2 + ((row.y + scrollY) % (scrH - 4));
                const drawX = scrX + Math.round(row.offset * scale);

                if (drawY >= scrY + 2 && drawY < scrY + scrH - 2) {
                    const rowColor = (idx % 2 === 0) ? textBright : textDim;
                    drawRect(drawX, drawY, Math.min(Math.round(row.len * scale), scrX + scrW - 2 - drawX), Math.round(1 * scale), rowColor);

                    const cursorX = drawX + Math.round(row.len * scale) + Math.round(2 * scale);
                    if (cursorX < scrX + scrW - 2) {
                        drawRect(cursorX, drawY, Math.round(2 * scale), Math.round(1 * scale), textBright);
                    }
                }
            });
        } 
        else if (kioskType === 'heart') {
            const heartRamp = pal.ramps.red || [[168,0,32], [228,0,88], [248,120,88]];
            const flickerBrightness = (frameIdx % 2 === 0) ? 1.0 : 0.75;

            const hcx = scrX + scrW / 2;
            const hcy = scrY + scrH / 2;
            const hRadius = Math.round(8 * scale);

            for (let py = scrY + 2; py < scrY + scrH - 2; py++) {
                for (let px = scrX + 2; px < scrX + scrW - 2; px++) {
                    const nx = (px - hcx) / hRadius;
                    const ny = -(py - hcy) / hRadius + 0.15;
                    const a = nx * nx + ny * ny - 1;
                    const inHeart = (a * a * a - nx * nx * ny * ny * ny) <= 0;

                    if (inHeart) {
                        const idx = (py * size + px) * 4;
                        const isGlint = (px < hcx - 2 * scale && py < hcy - 2 * scale);
                        const shade = isGlint ? 
                            (pal.ramps.pink ? pal.ramps.pink[pal.ramps.pink.length - 1] : [255, 180, 220]) : 
                            heartRamp[Math.floor((frameIdx % heartRamp.length))];
                        
                        const finalRgb = [
                            Math.floor(shade[0] * flickerBrightness),
                            Math.floor(shade[1] * flickerBrightness),
                            Math.floor(shade[2] * flickerBrightness)
                        ];
                        setPixel(data, idx, applyBright(finalRgb));
                    }
                }
            }
        } 
        else if (kioskType === 'yarn' || isExpandedYarn) {
            const greenRamp = pal.ramps.green || [[0,64,0], [0,104,0], [0,184,0], [184,248,24]];
            const flickerMult = (frameIdx % 2 === 0) ? 1.0 : 0.82;

            const ycx = scrX + scrW / 2;
            const ycy = scrY + scrH / 2;
            const yRadius = Math.round((isExpandedYarn ? 18 : 8.5) * scale);

            const numStrands = 18;
            const angleStep = Math.PI / numStrands;
            const rotationPhase = (frameIdx * Math.PI) / 8;

            for (let py = scrY + 2; py < scrY + scrH - 2; py++) {
                for (let px = scrX + 2; px < scrX + scrW - 2; px++) {
                    const dist = Math.hypot(px - ycx, py - ycy);
                    if (dist <= yRadius) {
                        const idx = (py * size + px) * 4;
                        setPixel(data, idx, applyBright([
                            Math.floor(greenRamp[0][0] * flickerMult),
                            Math.floor(greenRamp[0][1] * flickerMult),
                            Math.floor(greenRamp[0][2] * flickerMult)
                        ]));
                    }
                }
            }

            for (let i = 0; i < numStrands; i++) {
                const angle = i * angleStep + rotationPhase;
                const shadeIdx = (i % (greenRamp.length - 1)) + 1;
                const strandColor = greenRamp[shadeIdx];

                const x1 = ycx + Math.cos(angle) * (yRadius * 0.9);
                const y1 = ycy + Math.sin(angle) * (yRadius * 0.9);
                const x2 = ycx - Math.cos(angle) * (yRadius * 0.9);
                const y2 = ycy - Math.sin(angle) * (yRadius * 0.9);

                const steps = Math.hypot(x2 - x1, y2 - y1) * 1.5;
                for (let s = 0; s <= steps; s++) {
                    const t = s / (steps || 1);
                    const sx_pos = Math.floor(x1 + (x2 - x1) * t);
                    const sy_pos = Math.floor(y1 + (y2 - y1) * t);

                    if (sx_pos >= scrX + 2 && sx_pos < scrX + scrW - 2 && sy_pos >= scrY + 2 && sy_pos < scrY + scrH - 2) {
                        const idx = (sy_pos * size + sx_pos) * 4;
                        setPixel(data, idx, applyBright([
                            Math.floor(strandColor[0] * flickerMult),
                            Math.floor(strandColor[1] * flickerMult),
                            Math.floor(strandColor[2] * flickerMult)
                        ]));
                    }
                }
            }

            if (isExpandedYarn && (frameIdx % 2 !== 0)) {
                const overlayColor = (kioskType === 'noYarn') ? 
                    (pal.ramps.red ? pal.ramps.red[pal.ramps.red.length - 1] : [255, 30, 30]) : 
                    (pal.ramps.green ? pal.ramps.green[pal.ramps.green.length - 1] : [30, 255, 30]);

                const drawThickSegment = (x1, y1, x2, y2, colorRgb, thickness) => {
                    const steps = Math.hypot(x2 - x1, y2 - y1) * 2;
                    const halfThick = Math.floor(thickness / 2);

                    for (let s = 0; s <= steps; s++) {
                        const t = s / (steps || 1);
                        const cx = Math.floor(x1 + (x2 - x1) * t);
                        const cy = Math.floor(y1 + (y2 - y1) * t);

                        for (let dx = -halfThick; dx <= halfThick; dx++) {
                            for (let dy = -halfThick; dy <= halfThick; dy++) {
                                const px = cx + dx;
                                const py = cy + dy;
                                if (px >= scrX + 2 && px < scrX + scrW - 2 && py >= scrY + 2 && py < scrY + scrH - 2) {
                                    const idx = (py * size + px) * 4;
                                    setPixel(data, idx, applyBright(colorRgb));
                                }
                            }
                        }
                    }
                };

                const thick = Math.max(2, Math.round(5 * scale));
                const span = yRadius * 0.85;

                if (kioskType === 'noYarn') {
                    drawThickSegment(ycx - span, ycy - span, ycx + span, ycy + span, overlayColor, thick);
                    drawThickSegment(ycx + span, ycy - span, ycx - span, ycy + span, overlayColor, thick);
                } else if (kioskType === 'yarnAllowed') {
                    const p1x = ycx - span * 0.8;
                    const p1y = ycy;
                    const p2x = ycx - span * 0.1;
                    const p2y = ycy + span * 0.7;
                    const p3x = ycx + span * 0.9;
                    const p3y = ycy - span * 0.7;

                    drawThickSegment(p1x, p1y, p2x, p2y, overlayColor, thick);
                    drawThickSegment(p2x, p2y, p3x, p3y, overlayColor, thick);
                }
            }
        }

        if (!isExpandedYarn) {
            const panelY = Math.round(44 * scale);

            const btnBoxX = Math.round(6 * scale);
            const btnBoxW = Math.round(22 * scale);
            const btnBoxH = Math.round(15 * scale);

            drawBevelBorder2px(btnBoxX, panelY, btnBoxW, btnBoxH, midMetal);

            const redBright = pal.ramps.red ? pal.ramps.red[pal.ramps.red.length - 1] : [255, 51, 51];
            const redDim = pal.ramps.red ? pal.ramps.red[0] : [102, 0, 0];

            for (let r = 0; r < 2; r++) {
                for (let c = 0; c < 3; c++) {
                    const bx = btnBoxX + Math.round((3 + c * 6) * scale);
                    const by = panelY + Math.round((3 + r * 5) * scale);
                    const isLit = ((r + c + frameIdx) % 3 === 0);

                    drawRect(bx, by, Math.round(4 * scale), Math.round(3 * scale), isLit ? redBright : redDim);
                }
            }

            const chuteX = Math.round(31 * scale);
            const chuteW = Math.round(27 * scale);
            const chuteH = Math.round(15 * scale);

            drawBevelBorder2px(chuteX, panelY, chuteW, chuteH, midMetal);

            drawRect(chuteX + Math.round(3 * scale), panelY + Math.round(3 * scale), chuteW - Math.round(6 * scale), chuteH - Math.round(6 * scale), [17, 17, 21]);
            drawRect(chuteX + Math.round(4 * scale), panelY + Math.round(4 * scale), chuteW - Math.round(8 * scale), Math.round(6 * scale), lightMetal);
            drawRect(chuteX + Math.round(4 * scale), panelY + Math.round(10 * scale), chuteW - Math.round(8 * scale), Math.round(1 * scale), darkMetal);

            const ledColor = (frameIdx > 1) ? 
                (pal.ramps.green ? pal.ramps.green[pal.ramps.green.length - 1] : [0, 255, 0]) : 
                (pal.ramps.green ? pal.ramps.green[0] : [0, 85, 0]);

            drawRect(chuteX + Math.round(21 * scale), panelY + Math.round(2 * scale), Math.round(2 * scale), Math.round(2 * scale), ledColor);
        }
    },

    generateKeyItem: function(data, size, currentMode, pal, cfg, applyBright) {
        const rampKey = cfg.keyItemColorRamp || 'yellow';
        const bowStyle = cfg.keyItemBowStyle || 'round';
        const bitStyle = cfg.keyItemBitStyle || 'skeleton';
        const glowIntensity = (cfg.keyItemGlow || 85) / 100;
        const scalePct = (cfg.keyItemScale || 80) / 100;
        const hasShadow = cfg.keyItemHasShadow !== false;

        const stalkWidthPixels = Math.floor(cfg.keyItemShaftThickness || 3);
        const bitPixelThickness = Math.floor(cfg.keyItemBitThickness || 3);

        const activeRamp = pal.ramps[rampKey] || pal.ramps.yellow;
        const whiteColor = pal.ramps.gray[pal.ramps.gray.length - 1];

        const cx = size / 2;
        const cy = size / 2 - (hasShadow ? size * 0.04 : 0);
        const totalLen = (size * 0.8) * scalePct;

        const bowRadius = totalLen * 0.22;
        const bowCenterY = cy - totalLen * 0.32;

        const shaftTopY = bowCenterY;
        const shaftBottomY = cy + totalLen * 0.42;

        const halfStalkW = Math.floor(stalkWidthPixels / 2);
        const stalkRightPixel = cx + Math.floor(stalkWidthPixels - halfStalkW) - 1;

        const topBitRegionY = cy + Math.floor(totalLen * 0.15);
        const totalBitRegionLength = (shaftBottomY - topBitRegionY);
        const gapPixels = 1;
        const minSpacePerBit = bitPixelThickness + gapPixels;
        
        let skeletonBits = [];
        let modernTeeth = [];

        if (bitStyle === 'skeleton' && totalBitRegionLength > minSpacePerBit) {
            const bitRegionW = Math.floor(totalLen * 0.28);
            let currentY = topBitRegionY + gapPixels;
            while (currentY + bitPixelThickness < shaftBottomY) {
                skeletonBits.push({ y: currentY, h: bitPixelThickness, w: bitRegionW });
                currentY += bitPixelThickness + gapPixels;
            }
        } 
        else if (bitStyle === 'modern' && totalBitRegionLength > minSpacePerBit) {
            let currentY = topBitRegionY;
            const maxToothWidth = Math.floor(totalLen * 0.28);

            while (currentY < shaftBottomY - 1) {
                const toothHeight = Math.max(2, bitPixelThickness + 1);
                for (let step = 0; step < toothHeight; step++) {
                    const evalY = currentY + step;
                    if (evalY >= shaftBottomY) break;

                    const rampRatio = (step + 1) / toothHeight;
                    const toothW = Math.max(1, Math.floor(maxToothWidth * rampRatio));
                    modernTeeth.push({ y: evalY, w: toothW });
                }
                currentY += toothHeight;
            }
        }

        function isInsideBow(px, py) {
            const dx = px - cx;
            const dy = py - bowCenterY;

            if (bowStyle === 'round') {
                const outerR = bowRadius;
                const innerR = bowRadius * 0.45;
                const d2 = dx * dx + dy * dy;
                return (d2 <= outerR * outerR) && (d2 >= innerR * innerR);
            } 
            else if (bowStyle === 'heart') {
                const nx = dx / (bowRadius * 0.95);
                const ny = -dy / (bowRadius * 0.95) + 0.15;
                const a = nx * nx + ny * ny - 1;
                const inOuter = (a * a * a - nx * nx * ny * ny * ny) <= 0;

                const inx = dx / (bowRadius * 0.45);
                const iny = -dy / (bowRadius * 0.45) + 0.15;
                const ina = inx * inx + iny * iny - 1;
                const inInner = (ina * ina * ina - inx * inx * iny * iny * iny) <= 0;

                return inOuter && !inInner;
            }
            else if (bowStyle === 'ornate') {
                const rMain = bowRadius * 0.75;
                const mainDist2 = dx * dx + dy * dy;
                const inMain = (mainDist2 <= rMain * rMain) && (mainDist2 >= (rMain * 0.45) ** 2);

                const subR = bowRadius * 0.48;
                const subSubR = subR * 0.45;

                const ldx = px - (cx - bowRadius * 0.65);
                const ldy = py - bowCenterY;
                const inLeft = (ldx * ldx + ldy * ldy <= subR * subR) && (ldx * ldx + ldy * ldy >= subSubR * subSubR);

                const rdx = px - (cx + bowRadius * 0.65);
                const rdy = py - bowCenterY;
                const inRight = (rdx * rdx + rdy * rdy <= subR * subR) && (rdx * rdx + rdy * rdy >= subSubR * subSubR);

                const tdx = px - cx;
                const tdy = py - (bowCenterY - bowRadius * 0.65);
                const inTop = (tdx * tdx + tdy * tdy <= subR * subR) && (tdx * tdx + tdy * tdy >= subSubR * subSubR);

                return inMain || inLeft || inRight || inTop;
            }
            return false;
        }

        function isInsideShaft(px, py) {
            const shaftXStart = cx - halfStalkW;
            const shaftXEnd = shaftXStart + stalkWidthPixels - 1; 
            return (px >= shaftXStart && px <= shaftXEnd) && (py >= shaftTopY && py <= shaftBottomY);
        }

        function isInsideBit(px, py) {
            if (py < topBitRegionY || py > shaftBottomY) return false;
            if (px <= stalkRightPixel) return false;

            if (bitStyle === 'skeleton') {
                for (let bit of skeletonBits) {
                    if (py >= bit.y && py < bit.y + bit.h && px <= stalkRightPixel + bit.w) {
                        return true;
                    }
                }
            } 
            else if (bitStyle === 'modern') {
                for (let t of modernTeeth) {
                    if (py === t.y && px <= stalkRightPixel + t.w) {
                        return true;
                    }
                }
            }
            return false;
        }

        function isInsideKey(px, py) {
            return isInsideBow(px, py) || isInsideShaft(px, py) || isInsideBit(px, py);
        }

        function isInsideShadow(px, py) {
            const offset = totalLen * 0.08;
            return isInsideKey(px - offset, py - offset);
        }

        for (let y = 0; y < size; y++) {
            for (let x = 0; x < size; x++) {
                const idx = (y * size + x) * 4;
                const inBody = isInsideKey(x, y);

                if (!inBody) {
                    if (hasShadow && isInsideShadow(x, y)) {
                        setPixel(data, idx, applyBright(pal.black));
                    } else {
                        data[idx + 3] = 0;
                    }
                    continue;
                }

                const nUp = isInsideKey(x, y - 1);
                const nDown = isInsideKey(x, y + 1);
                const nLeft = isInsideKey(x - 1, y);
                const nRight = isInsideKey(x + 1, y);

                if (!nUp || !nDown || !nLeft || !nRight) {
                    setPixel(data, idx, applyBright(pal.black));
                    continue;
                }

                const normX = (x - cx) / (totalLen * 0.5);
                const normY = (y - cy) / (totalLen * 0.5);

                let intensity = 1.0 - (Math.hypot(normX - (-0.4), normY - (-0.4)) / 1.5);
                intensity = Math.max(0.15, Math.min(1.0, intensity));

                const glintX = cx - bowRadius * 0.35;
                const glintY = bowCenterY - bowRadius * 0.35;
                const glintDist = Math.hypot(x - glintX, y - glintY);
                const isGlint = glintDist <= Math.max(1.2, bowRadius * 0.28 * glowIntensity) && isInsideBow(x, y);

                if (isGlint) {
                    setPixel(data, idx, applyBright(whiteColor));
                } else {
                    setPixel(data, idx, applyBright(sampleRamp(activeRamp, intensity, currentMode)));
                }
            }
        }
    },

    generateDoorTexture: function(data, size, currentMode, pal, cfg, applyBright) {
        const style = cfg.doorStyle || 'wooden';
        const rampKey = cfg.doorRamp || 'brown';
        const hasFrame = cfg.doorHasFrame !== false;
        const hasExitSign = cfg.doorHasExitSign === true;
        const hasHandle = cfg.doorHasHandle !== false;
        const handleSide = cfg.doorHandleSide || 'right';

        const hasLock = cfg.doorHasLock !== false;
        const lockType = cfg.doorLockType || 'padlock';
        const keyRampKey = cfg.doorKeyRamp || 'yellow';

        const activeRamp = pal.ramps[rampKey] || pal.ramps.brown;
        const darkRamp = pal.ramps.darkGray || pal.ramps.gray;
        const brassRamp = pal.ramps.yellow;
        const keyRamp = pal.ramps[keyRampKey] || pal.ramps.yellow;

        const frameWidth = hasFrame ? Math.max(2, Math.floor(size * 0.08)) : 0;
        const dx1 = frameWidth;
        const dy1 = frameWidth;
        const dx2 = size - 1 - frameWidth;
        const dy2 = size - 1 - frameWidth;

        const numPlanks = 4;
        const plankWidth = (dx2 - dx1 + 1) / numPlanks;
        const plankSeeds = [];
        for (let i = 0; i < numPlanks; i++) {
            plankSeeds.push({
                centerPrimary: (Math.random() * 0.6 + 0.2) * size,
                knotPrimary: (Math.random() * 0.6 + 0.2) * size,
                knotPerp: dx1 + (i + 0.5) * plankWidth,
                hasKnot: Math.random() < 0.45,
                knotRadius: 2.0 + Math.random() * 3.0
            });
        }

        const knobY = Math.floor(size * 0.55);
        const knobMargin = Math.floor((dx2 - dx1) * 0.18);
        const knobX = (handleSide === 'right') ? dx2 - knobMargin : dx1 + knobMargin;
        const knobRadius = Math.max(2, Math.floor(size * 0.05));

        const lockCenterX = dx1 + Math.floor((dx2 - dx1) / 2);
        const lockCenterY = dy1 + Math.floor((dy2 - dy1) / 2);

        for (let y = 0; y < size; y++) {
            for (let x = 0; x < size; x++) {
                const idx = (y * size + x) * 4;

                if (hasFrame && (x < dx1 || x > dx2 || y < dy1 || y > dy2)) {
                    const isOuterBorder = (x === 0 || x === size - 1 || y === 0 || y === size - 1);
                    const isInnerBevel = (x === dx1 - 1 || x === dx2 + 1 || y === dy1 - 1 || y === dy2 + 1);

                    if (isOuterBorder || isInnerBevel) {
                        setPixel(data, idx, applyBright(pal.black));
                    } else {
                        const frameColor = darkRamp[Math.floor(darkRamp.length * 0.6)];
                        setPixel(data, idx, applyBright(frameColor));
                    }
                    continue;
                }

                if (hasExitSign) {
                    const signW = Math.max(16, Math.floor((dx2 - dx1 + 1) * 0.48));
                    const signH = Math.max(8, Math.floor(size * 0.16));
                    const signX1 = dx1 + Math.floor(((dx2 - dx1 + 1) - signW) / 2);
                    const signY1 = dy1 + 1;
                    const signX2 = signX1 + signW - 1;
                    const signY2 = signY1 + signH - 1;

                    if (x >= signX1 && x <= signX2 && y >= signY1 && y <= signY2) {
                        const isOuterHousing = (x === signX1 || x === signX2 || y === signY1 || y === signY2);
                        if (isOuterHousing) {
                            setPixel(data, idx, applyBright(pal.black));
                        } else {
                            const rx = x - signX1 - 1;
                            const ry = y - signY1 - 1;
                            const innerW = signW - 2;
                            const innerH = signH - 2;

                            const redColor = pal.ramps.red[pal.ramps.red.length - 1];
                            const whiteColor = pal.ramps.gray[pal.ramps.gray.length - 1];

                            const fontE = [[1,1,1,1],[1,0,0,0],[1,1,1,0],[1,0,0,0],[1,1,1,1]];
                            const fontX = [[1,0,0,0,1],[0,1,0,1,0],[0,0,1,0,0],[0,1,0,1,0],[1,0,0,0,1]];
                            const fontI = [[1,1,1],[0,1,0],[0,1,0],[0,1,0],[1,1,1]];
                            const fontT = [[1,1,1,1,1],[0,0,1,0,0],[0,0,1,0,0],[0,0,1,0,0],[0,0,1,0,0]];

                            const fontH = 5;
                            const totalFontW = 4 + 1 + 5 + 1 + 3 + 1 + 5; 
                            const scale = Math.max(1, Math.min(Math.floor(innerW / totalFontW), Math.floor(innerH / fontH)));
                            
                            const textW = totalFontW * scale;
                            const textH = fontH * scale;

                            const startX = Math.floor((innerW - textW) / 2);
                            const startY = Math.floor((innerH - textH) / 2);

                            let isText = false;

                            if (rx >= startX && rx < startX + textW && ry >= startY && ry < startY + textH) {
                                const texX = Math.floor((rx - startX) / scale);
                                const texY = Math.floor((ry - startY) / scale);

                                let currentOffset = 0;

                                if (texX >= currentOffset && texX < currentOffset + 4) {
                                    if (fontE[texY] && fontE[texY][texX - currentOffset]) isText = true;
                                }
                                currentOffset += 4 + 1; 

                                if (texX >= currentOffset && texX < currentOffset + 5) {
                                    if (fontX[texY] && fontX[texY][texX - currentOffset]) isText = true;
                                }
                                currentOffset += 5 + 1;

                                if (texX >= currentOffset && texX < currentOffset + 3) {
                                    if (fontI[texY] && fontI[texY][texX - currentOffset]) isText = true;
                                }
                                currentOffset += 3 + 1;

                                if (texX >= currentOffset && texX < currentOffset + 5) {
                                    if (fontT[texY] && fontT[texY][texX - currentOffset]) isText = true;
                                }
                            }

                            setPixel(data, idx, applyBright(isText ? whiteColor : redColor));
                        }
                        continue;
                    }

                    if (y === signY2 + 1 && x >= signX1 && x <= signX2) {
                        setPixel(data, idx, applyBright(pal.black));
                        continue;
                    }
                }

                if (hasLock) {
                    const ldx = x - lockCenterX;
                    const ldy = y - lockCenterY;

                    if (lockType === 'plate') {
                        const plateRx = Math.max(3, Math.floor(size * 0.12));
                        const plateRy = Math.max(5, Math.floor(size * 0.18));

                        if (Math.abs(ldx) <= plateRx && Math.abs(ldy) <= plateRy) {
                            const isCircleTop = (ldx * ldx + (ldy + 1) * (ldy + 1)) <= Math.max(1, size * 0.035) ** 2;
                            const isSlotBottom = Math.abs(ldx) <= Math.max(1, Math.floor(size * 0.02)) && ldy >= 0 && ldy <= Math.floor(size * 0.08);

                            if (isCircleTop || isSlotBottom || Math.abs(ldx) === plateRx || Math.abs(ldy) === plateRy) {
                                setPixel(data, idx, applyBright(pal.black));
                            } else {
                                const normDist = 1.0 - (Math.abs(ldx) / plateRx + Math.abs(ldy) / plateRy) * 0.5;
                                setPixel(data, idx, applyBright(sampleRamp(keyRamp, normDist, currentMode)));
                            }
                            continue;
                        }
                    } 
                    else if (lockType === 'padlock') {
                        const bodyWidth = Math.max(4, Math.floor(size * 0.14));
                        const bodyHeight = Math.max(4, Math.floor(size * 0.12));
                        const shackleR = Math.floor(bodyWidth * 0.7);
                        const shackleCY = lockCenterY - Math.floor(bodyHeight * 0.5);

                        const shackleDx = ldx;
                        const shackleDy = y - shackleCY;
                        const shackleDist = Math.hypot(shackleDx, shackleDy);
                        const shackleThickness = Math.max(1, Math.floor(size * 0.03));

                        const isShackleArc = (shackleDist <= shackleR && shackleDist >= shackleR - shackleThickness && y <= shackleCY);
                        const isShackleLegs = (Math.abs(Math.abs(ldx) - (shackleR - Math.floor(shackleThickness / 2))) <= Math.floor(shackleThickness / 2) && y > shackleCY && y < lockCenterY);

                        if (isShackleArc || isShackleLegs) {
                            if (shackleDist >= shackleR - 0.5 || shackleDist <= shackleR - shackleThickness + 0.5) {
                                setPixel(data, idx, applyBright(pal.black));
                            } else {
                                setPixel(data, idx, applyBright(darkRamp[darkRamp.length - 1]));
                            }
                            continue;
                        }

                        if (Math.abs(ldx) <= bodyWidth && Math.abs(ldy) <= bodyHeight) {
                            const isKeyholeTop = (ldx * ldx + (ldy + 1) * (ldy + 1)) <= Math.max(1, size * 0.03) ** 2;
                            const isKeyholeSlot = Math.abs(ldx) <= Math.max(1, Math.floor(size * 0.015)) && ldy >= 0 && ldy <= Math.floor(size * 0.06);

                            if (isKeyholeTop || isKeyholeSlot || Math.abs(ldx) === bodyWidth || Math.abs(ldy) === bodyHeight) {
                                setPixel(data, idx, applyBright(pal.black));
                            } else {
                                const normDist = Math.max(0, Math.min(1, 1.0 - (Math.hypot(ldx, ldy) / (bodyWidth * 1.2))));
                                setPixel(data, idx, applyBright(sampleRamp(keyRamp, normDist, currentMode)));
                            }
                            continue;
                        }
                    }
                }

                if (hasHandle) {
                    const kdx = x - knobX;
                    const kdy = y - knobY;
                    const kdist = Math.sqrt(kdx * kdx + kdy * kdy);

                    if (kdist <= knobRadius) {
                        if (kdist >= knobRadius - 1) {
                            setPixel(data, idx, applyBright(pal.black));
                        } else {
                            const normKDist = 1.0 - (kdist / knobRadius);
                            setPixel(data, idx, applyBright(sampleRamp(brassRamp, normKDist, currentMode)));
                        }
                        continue;
                    }

                    if (Math.abs(kdx) <= knobRadius + 1 && Math.abs(kdy) <= knobRadius * 1.8) {
                        if (Math.abs(kdx) === knobRadius + 1 || Math.abs(kdy) === Math.floor(knobRadius * 1.8)) {
                            setPixel(data, idx, applyBright(pal.black));
                        } else {
                            setPixel(data, idx, applyBright(darkRamp[1]));
                        }
                        continue;
                    }
                }

                if (style === 'wooden') {
                    const localX = x - dx1;
                    const plankIdx = Math.floor(localX / plankWidth);
                    const relX = localX % plankWidth;
                    const seed = plankSeeds[Math.min(plankIdx, numPlanks - 1)];

                    const isSeam = (relX === 0 || Math.floor(relX) === Math.floor(plankWidth) - 1);
                    if (isSeam) {
                        setPixel(data, idx, applyBright(pal.black));
                        continue;
                    }

                    let evalY = y;
                    let evalX = x;

                    if (seed && seed.hasKnot) {
                        const kdx = y - seed.knotPrimary;
                        const kdy = x - seed.knotPerp;
                        const kdist = Math.sqrt(kdx * kdx + kdy * kdy);

                        if (kdist <= seed.knotRadius) {
                            const coreShade = (kdist < seed.knotRadius * 0.5) ? pal.black : activeRamp[0];
                            setPixel(data, idx, applyBright(coreShade));
                            continue;
                        }

                        const deflectForce = Math.exp(-kdist * 0.12) * 6.0;
                        evalX += (kdy / (kdist + 0.001)) * deflectForce;
                        evalY += (kdx / (kdist + 0.001)) * deflectForce * 0.5;
                    }

                    const dY = (evalY - seed.centerPrimary) * 0.03;
                    const dX = (evalX - (dx1 + plankIdx * plankWidth)) * 0.18;
                    
                    const ringDist = Math.sqrt(dY * dY + dX * dX * 10.0);
                    const wave = Math.sin(ringDist * 6.0 + Math.sin(evalY * 0.05) * 1.5);
                    const normWave = (wave + 1.0) / 2.0;

                    setPixel(data, idx, applyBright(sampleRamp(activeRamp, normWave, currentMode)));
                } 
                else if (style === 'panel') {
                    const doorW = dx2 - dx1 + 1;
                    const doorH = dy2 - dy1 + 1;
                    const rx = x - dx1;
                    const ry = y - dy1;

                    const colW = Math.floor((doorW - 6) / 2);
                    const rowH = Math.floor((doorH - 8) / 2);

                    const inCol1 = rx >= 2 && rx < 2 + colW;
                    const inCol2 = rx >= doorW - 2 - colW && rx < doorW - 2;
                    const inRow1 = ry >= 3 && ry < 3 + rowH;
                    const inRow2 = ry >= doorH - 3 - rowH && ry < doorH - 3;

                    const isPanel = (inCol1 || inCol2) && (inRow1 || inRow2);

                    if (isPanel) {
                        const pLeft = inCol1 ? 2 : doorW - 2 - colW;
                        const pTop = inRow1 ? 3 : doorH - 3 - rowH;
                        const prx = rx - pLeft;
                        const pry = ry - pTop;

                        const isBevelTopLeft = (prx === 0 || pry === 0);
                        const isBevelBottomRight = (prx === colW - 1 || pry === rowH - 1);

                        if (isBevelTopLeft) {
                            setPixel(data, idx, applyBright(activeRamp[0]));
                        } else if (isBevelBottomRight) {
                            setPixel(data, idx, applyBright(activeRamp[activeRamp.length - 1]));
                        } else {
                            const normY = pry / rowH;
                            setPixel(data, idx, applyBright(sampleRamp(activeRamp, normY, currentMode)));
                        }
                    } else {
                        const baseShade = activeRamp[Math.floor(activeRamp.length / 2)];
                        setPixel(data, idx, applyBright(baseShade));
                    }
                }
                else if (style === 'scifi') {
                    const doorW = dx2 - dx1 + 1;
                    const doorH = dy2 - dy1 + 1;
                    const rx = x - dx1;
                    const ry = y - dy1;

                    const isCenterSeam = (rx === Math.floor(doorW / 2) || rx === Math.floor(doorW / 2) - 1);
                    const isRib = (ry % Math.floor(doorH / 4) === 0);

                    if (isCenterSeam) {
                        setPixel(data, idx, applyBright(pal.black));
                    } else if (isRib) {
                        setPixel(data, idx, applyBright(activeRamp[activeRamp.length - 1]));
                    } else {
                        const normX = rx / doorW;
                        const distFromSeam = Math.abs(normX - 0.5) * 2.0;
                        setPixel(data, idx, applyBright(sampleRamp(activeRamp, distFromSeam, currentMode)));
                    }
                }
            }
        }
    },

    generateHeartObject: function(data, size, currentMode, pal, cfg, applyBright) {
        const rampKey = cfg.heartColorRamp || 'red';
        const style = cfg.heartStyle || 'full';
        const glowIntensity = (cfg.heartGlow || 85) / 100;
        const scalePct = (cfg.heartScale || 75) / 100;
        const hasShadow = cfg.heartHasShadow !== false;

        const heartRamp = pal.ramps[rampKey] || pal.ramps.red;
        const darkRamp = pal.ramps.darkGray;
        const whiteColor = pal.ramps.gray[pal.ramps.gray.length - 1];

        const cx = size / 2;
        const cy = size / 2 - (hasShadow ? size * 0.05 : size * 0.02);
        const baseRadius = (size * 0.42) * scalePct;

        function isInsideHeart(px, py) {
            const nx = (px - cx) / baseRadius;
            const ny = -(py - cy) / baseRadius + 0.15;
            const x2 = nx * nx;
            const y2 = ny * ny;
            const a = x2 + y2 - 1;
            return (a * a * a - x2 * ny * ny * ny) <= 0;
        }

        function isInsideShadow(px, py) {
            const shadowY = cy + baseRadius * 1.15;
            const shadowRx = baseRadius * 0.9;
            const shadowRy = baseRadius * 0.18;
            return ((px - cx) / shadowRx) ** 2 + ((py - shadowY) / shadowRy) ** 2 <= 1.0;
        }

        for (let y = 0; y < size; y++) {
            for (let x = 0; x < size; x++) {
                const idx = (y * size + x) * 4;
                const inBody = isInsideHeart(x, y);

                if (!inBody) {
                    if (hasShadow && isInsideShadow(x, y)) {
                        setPixel(data, idx, applyBright(pal.black));
                    } else {
                        data[idx + 3] = 0;
                    }
                    continue;
                }

                const nUp = isInsideHeart(x, y - 1);
                const nDown = isInsideHeart(x, y + 1);
                const nLeft = isInsideHeart(x - 1, y);
                const nRight = isInsideHeart(x + 1, y);

                if (!nUp || !nDown || !nLeft || !nRight) {
                    setPixel(data, idx, applyBright(pal.black));
                    continue;
                }

                if (style === 'half' && x > cx) {
                    const borderDistance = Math.min(x - cx, y - (cy - baseRadius * 0.8));
                    const shade = borderDistance < 3 ? (darkRamp[1] || pal.black) : (darkRamp[0] || pal.black);
                    setPixel(data, idx, applyBright(shade));
                    continue;
                }

                const normX = (x - cx) / baseRadius;
                const normY = (y - cy) / baseRadius;

                let intensity = 1.0 - (Math.hypot(normX - (-0.45), normY - (-0.45)) / 1.6);
                intensity = Math.max(0.12, Math.min(1.0, intensity));

                if (style === 'glass') {
                    const nDiag1 = isInsideHeart(x - 2, y - 2);
                    const nDiag2 = isInsideHeart(x + 2, y + 2);
                    if (!nDiag1 || !nDiag2) intensity *= 0.65;
                }

                const glintX = cx - baseRadius * 0.45;
                const glintY = cy - baseRadius * 0.35;
                const glintDist = Math.hypot(x - glintX, y - glintY);
                const isGlint = glintDist <= Math.max(1.5, baseRadius * 0.22 * glowIntensity);

                if (isGlint) {
                    setPixel(data, idx, applyBright(whiteColor));
                } else {
                    setPixel(data, idx, applyBright(sampleRamp(heartRamp, intensity, currentMode)));
                }
            }
        }
    },

    generateWall1: function(data, size, currentMode, pal, cfg, applyBright) {
        const cChoice = cfg.wallColor || 'gray';
        const trimType = cfg.wallTrimType || 'wood';
        const hasFrame = cfg.wallHasFrame !== false;
        const artType = cfg.wallArtType || 'rorschach';
        const maxColors = cfg.colorCount || 8;

        let set = pal.grayWall; 
        if (cChoice === 'blue') set = pal.blueWall; 
        if (cChoice === 'red') set = pal.redWall;

        const tHeight = Math.floor(size * 0.18); 
        const bY = size - tHeight;

        const trimSeed = {
            centerPrimary: (Math.random() * 0.6 + 0.2) * size,
            knotPrimary: (Math.random() * 0.6 + 0.2) * size,
            knotPerp: bY + tHeight * 0.5,
            hasKnot: Math.random() < 0.5,
            knotRadius: 2.5 + Math.random() * 2.5
        };

        for (let y = 0; y < size; y++) {
            for (let x = 0; x < size; x++) {
                const idx = (y * size + x) * 4;

                if (y >= bY) {
                    if (y === bY || y === bY + 1) {
                        setPixel(data, idx, applyBright(pal.black));
                    } else {
                        if (trimType === 'legacy') {
                            const trimFactor = (y - bY) / tHeight;
                            setPixel(data, idx, applyBright(sampleRamp(pal.brownTrim, trimFactor, currentMode)));
                        } else {
                            const density = 6;
                            let evalX = x;
                            let evalY = y;

                            if (trimSeed.hasKnot) {
                                const kdx = x - trimSeed.knotPrimary;
                                const kdy = y - trimSeed.knotPerp;
                                const kdist = Math.sqrt(kdx * kdx + kdy * kdy);

                                if (kdist <= trimSeed.knotRadius) {
                                    const coreShade = (kdist < trimSeed.knotRadius * 0.5) ? pal.black : pal.woodBody[0];
                                    setPixel(data, idx, applyBright(coreShade));
                                    continue;
                                }

                                const deflectForce = Math.exp(-kdist * 0.12) * (density * 1.5);
                                evalY += (kdy / (kdist + 0.001)) * deflectForce;
                                evalX += (kdx / (kdist + 0.001)) * deflectForce * 0.5;
                            }

                            const dX = (evalX - trimSeed.centerPrimary) * 0.025;
                            const dY = (evalY - bY) * 0.22;
                            
                            const ringDist = Math.sqrt(dX * dX + dY * dY * 10.0);
                            const wave = Math.sin(ringDist * density * 2.0 + Math.sin(evalX * 0.05) * 1.5);
                            const normWave = (wave + 1.0) / 2.0;

                            setPixel(data, idx, applyBright(sampleRamp(pal.woodBody, normWave, currentMode)));
                        }
                    }
                } else {
                    if (currentMode === 'dynamic' || currentMode === 'highcolor') {
                        let baseRGB = [230, 230, 235]; 
                        if (cChoice === 'blue') baseRGB = [190, 215, 245]; 
                        if (cChoice === 'red') baseRGB = [240, 195, 195]; 

                        const textureFactor = currentMode === 'highcolor' ? (0.96 + Math.random() * 0.04) : (0.92 + Math.random() * 0.08);
                        let rgb = [baseRGB[0] * textureFactor, baseRGB[1] * textureFactor, baseRGB[2] * textureFactor];
                        
                        rgb = applyBright(rgb);
                        if (currentMode === 'dynamic') {
                            const step = 255 / (maxColors - 1);
                            rgb = [Math.round(rgb[0] / step) * step, Math.round(rgb[1] / step) * step, Math.round(rgb[2] / step) * step];
                        }
                        setPixel(data, idx, rgb);
                    } else {
                        const choice = applyBright(set[Math.floor(Math.random() * set.length)]);
                        setPixel(data, idx, choice);
                    }
                }
            }
        }

        if (hasFrame) {
            const fw = Math.floor(size * 0.65);
            const fh = Math.floor(bY * 0.65);
            const fx1 = Math.floor((size - fw) / 2);
            const fy1 = Math.floor((bY - fh) / 2);
            const fx2 = fx1 + fw - 1;
            const fy2 = fy1 + fh - 1;

            const innerBorder = 2;
            const canvasW = fw - innerBorder * 2;
            const canvasH = fh - innerBorder * 2;
            const cx1 = fx1 + innerBorder;
            const cy1 = fy1 + innerBorder;

            const artGrid = this.generatePictureArtwork(canvasW, canvasH, artType, pal);

            for (let y = fy1; y <= fy2; y++) {
                for (let x = fx1; x <= fx2; x++) {
                    const idx = (y * size + x) * 4;

                    const isFrameOuter = (x === fx1 || x === fx2 || y === fy1 || y === fy2);
                    const isFrameInner = (x === fx1 + 1 || x === fx2 - 1 || y === fy1 + 1 || y === fy2 - 1);

                    if (isFrameOuter) {
                        setPixel(data, idx, applyBright(pal.black));
                    } else if (isFrameInner) {
                        setPixel(data, idx, applyBright(pal.brownTrim[pal.brownTrim.length - 1]));
                    } else {
                        const relCanvasX = x - cx1;
                        const relCanvasY = y - cy1;
                        const cColor = artGrid[relCanvasY][relCanvasX];
                        setPixel(data, idx, applyBright(cColor));
                    }
                }
            }
        }
    },

generatePictureArtwork: function(width, height, type, pal) {
        const grid = Array(height).fill().map(() => Array(width).fill([0, 0, 0]));

        if (type === 'bulletinBoard' || type === 'bulletin') {
            const darkBrown = (pal.ramps && pal.ramps.brown) ? pal.ramps.brown[1] : [80, 48, 0];
            const midTan    = (pal.ramps && pal.ramps.brown) ? pal.ramps.brown[2] : [172, 124, 0];
            const lightTan  = (pal.ramps && pal.ramps.brown) ? pal.ramps.brown[3] : [228, 92, 16];
            const paperWhite = pal.ramps.gray ? pal.ramps.gray[pal.ramps.gray.length - 1] : [248, 248, 248];
            const paperShadow = (pal.ramps && pal.ramps.darkGray) ? pal.ramps.darkGray[1] : [48, 48, 48];
            const blackText = pal.black || [0, 0, 0];

            const tackColors = [
                (pal.ramps && pal.ramps.red) ? pal.ramps.red[pal.ramps.red.length - 1] : [248, 56, 0],
                (pal.ramps && pal.ramps.blue) ? pal.ramps.blue[pal.ramps.blue.length - 1] : [0, 120, 248],
                (pal.ramps && pal.ramps.yellow) ? pal.ramps.yellow[pal.ramps.yellow.length - 1] : [248, 216, 0]
            ];

            // 1. Dithered Brown/Tan Corkboard Background (smooth in highcolor)
            for (let y = 0; y < height; y++) {
                for (let x = 0; x < width; x++) {
                    const noise = (Math.sin(x * 12.9898 + y * 78.233) * 43758.5453) % 1;
                    if (currentMode === 'highcolor') {
                        const t = 0.45 + Math.abs(noise) * 0.45;
                        grid[y][x] = sampleRamp([darkBrown, midTan, lightTan], t, currentMode);
                    } else {
                        const isChecker = (x + y) % 2 === 0;
                        let baseCol = isChecker ? midTan : lightTan;
                        if (Math.abs(noise) < 0.2) baseCol = darkBrown;
                        grid[y][x] = baseCol;
                    }
                }
            }

            // Helper to draw a thumb tack dot
            const drawTack = (tx, ty, colorRgb) => {
                const points = [
                    { dx: 0, dy: 0 }, { dx: -1, dy: 0 }, { dx: 1, dy: 0 },
                    { dx: 0, dy: -1 }, { dx: 0, dy: 1 }
                ];
                points.forEach(p => {
                    const px = Math.floor(tx + p.dx);
                    const py = Math.floor(ty + p.dy);
                    if (px >= 0 && px < width && py >= 0 && py < height) {
                        grid[py][px] = colorRgb;
                    }
                });
            };

            // 2. Papers Generation
            const numPapers = 2 + Math.floor(Math.random() * 2);
            for (let i = 0; i < numPapers; i++) {
                const pw = Math.floor(width * (0.28 + Math.random() * 0.12));
                const ph = Math.floor(height * (0.35 + Math.random() * 0.15));
                const px = Math.floor(width * 0.08 + (i * (width * 0.38)) + (Math.random() * 4 - 2));
                const py = Math.floor(height * 0.12 + (Math.random() * (height * 0.2)));

                // Shadow under paper
                for (let y = py + 1; y < py + ph + 1; y++) {
                    for (let x = px + 1; x < px + pw + 1; x++) {
                        if (x >= 0 && x < width && y >= 0 && y < height) {
                            grid[y][x] = paperShadow;
                        }
                    }
                }

                // Paper surface
                const paperType = (i % 2 === 0) ? 'text' : 'shapes';
                for (let y = py; y < py + ph; y++) {
                    for (let x = px; x < px + pw; x++) {
                        if (x >= 0 && x < width && y >= 0 && y < height) {
                            let cellCol = paperWhite;
                            const rx = x - px;
                            const ry = y - py;

                            if (paperType === 'text') {
                                // Black horizontal lines representing text
                                if (ry > 3 && ry < ph - 3 && ry % 3 === 0) {
                                    const margin = Math.floor(pw * 0.15);
                                    const lineEnd = pw - Math.floor(pw * (0.15 + (ry % 2 === 0 ? 0.1 : 0.3)));
                                    if (rx >= margin && rx <= lineEnd) {
                                        cellCol = blackText;
                                    }
                                }
                            } else {
                                // Geometric shape on paper
                                const cx = Math.floor(pw / 2);
                                const cy = Math.floor(ph / 2);
                                const shapeRad = Math.floor(Math.min(pw, ph) * 0.28);
                                if (Math.hypot(rx - cx, ry - cy) <= shapeRad) {
                                    cellCol = blackText;
                                }
                            }

                            grid[y][x] = cellCol;
                        }
                    }
                }

                // Thumb tacks at the top corners of the paper
                const tackColor = tackColors[i % tackColors.length];
                drawTack(px + 2, py + 2, tackColor);
                drawTack(px + pw - 3, py + 2, tackColor);
            }

            // 3. Extra Thumb Tacks in the Bottom-Left Corner
            const cornerTacks = [
                { x: Math.floor(width * 0.12), y: Math.floor(height * 0.82), col: tackColors[0] },
                { x: Math.floor(width * 0.24), y: Math.floor(height * 0.85), col: tackColors[0] },
                { x: Math.floor(width * 0.32), y: Math.floor(height * 0.78), col: tackColors[1] },
                { x: Math.floor(width * 0.40), y: Math.floor(height * 0.83), col: tackColors[1] }
            ];

            cornerTacks.forEach(tack => {
                drawTack(tack.x, tack.y, tack.col);
            });

        } 
        else if (type === 'mountain') {
            const skyColor = pal.ramps.blue[pal.ramps.blue.length - 1];
            const sunColor = pal.yellow;
            const cloudColor = pal.ramps.gray[pal.ramps.gray.length - 1];

            const sunX = Math.floor(Math.random() * (width * 0.6)) + Math.floor(width * 0.2);
            const sunY = Math.floor(Math.random() * (height * 0.25)) + Math.floor(height * 0.2);
            const sunR = Math.floor(Math.min(width, height) * 0.12);

            const cloudX = Math.floor(Math.random() * width);
            const cloudY = Math.floor(height * 0.25);
            const cloudRx = Math.floor(width * 0.22);
            const cloudRy = Math.floor(height * 0.08);

            const peak1H = height * (0.4 + Math.random() * 0.15);
            const peak2H = height * (0.55 + Math.random() * 0.15);

            const bgMountColor = pal.ramps.purple ? pal.ramps.purple[1] : pal.ramps.gray[1];
            const fgMountColor = pal.ramps.green ? pal.ramps.green[0] : pal.ramps.darkGray[1];

            for (let y = 0; y < height; y++) {
                for (let x = 0; x < width; x++) {
                    let col = skyColor;

                    if ((x - sunX) ** 2 + (y - sunY) ** 2 <= sunR ** 2) {
                        col = sunColor;
                    }

                    const cDx = (x - cloudX) / cloudRx;
                    const cDy = (y - cloudY) / cloudRy;
                    if (cDx * cDx + cDy * cDy <= 1.0) {
                        col = cloudColor;
                    }

                    const bgHeight = height - Math.abs(x - width * 0.35) * 0.85;
                    if (y >= bgHeight && y >= height - peak1H) {
                        col = bgMountColor;
                    }

                    const fgHeight = height - Math.abs(x - width * 0.65) * 1.1;
                    if (y >= fgHeight && y >= height - peak2H) {
                        col = fgMountColor;
                    }

                    grid[y][x] = col;
                }
            }
        } 
        else if (type === 'rorschach') {
            const rampKeys = Object.keys(pal.ramps);
            const bgRampKey = rampKeys[Math.floor(Math.random() * rampKeys.length)];
            let inkRampKey = rampKeys[Math.floor(Math.random() * rampKeys.length)];
            
            if (inkRampKey === bgRampKey) {
                inkRampKey = (bgRampKey === 'gray') ? 'purple' : 'darkGray';
            }

            const bgRamp = pal.ramps[bgRampKey];
            const inkRamp = pal.ramps[inkRampKey];

            const bg = bgRamp[bgRamp.length - 1]; 
            const ink = inkRamp[0];                

            const halfW = Math.ceil(width / 2);
            const seedMatrix = [];

            const centerScaleX = 0.35 + Math.random() * 0.25;
            const centerScaleY = 0.35 + Math.random() * 0.25;
            const phase1 = Math.random() * Math.PI * 2;
            const phase2 = Math.random() * Math.PI * 2;
            const phase3 = Math.random() * Math.PI * 2;
            const roughness = 0.25 + Math.random() * 0.2;

            for (let y = 0; y < height; y++) {
                seedMatrix[y] = [];
                for (let x = 0; x < halfW; x++) {
                    const normX = (halfW - 1 - x) / (width * centerScaleX);
                    const normY = (y - height / 2) / (height * centerScaleY);
                    
                    const baseDist = Math.sqrt(normX * normX + normY * normY);

                    const angle = Math.atan2(normY, normX);
                    const distortion = Math.sin(angle * 3 + phase1) * 0.25 + 
                                       Math.cos(angle * 5 + phase2) * 0.15 + 
                                       Math.sin(angle * 8 + phase3) * 0.1;

                    const threshold = 1.0 + distortion;
                    const isBlot = (baseDist + (Math.random() - 0.5) * roughness) < threshold;
                    seedMatrix[y][x] = isBlot;
                }
            }

            for (let y = 0; y < height; y++) {
                for (let x = 0; x < width; x++) {
                    const evalX = (x < halfW) ? x : (width - 1 - x);
                    grid[y][x] = seedMatrix[y][evalX] ? ink : bg;
                }
            }
        } 
        else if (type === 'shapes') {
            const bgRamps = [pal.ramps.blue, pal.ramps.purple, pal.ramps.teal, pal.ramps.yellow];
            const chosenBgRamp = bgRamps[Math.floor(Math.random() * bgRamps.length)];
            const bg = chosenBgRamp[0];

            for (let y = 0; y < height; y++) {
                for (let x = 0; x < width; x++) grid[y][x] = bg;
            }

            const shapeRamps = [pal.ramps.red, pal.ramps.yellow, pal.ramps.green, pal.ramps.blue, pal.ramps.teal];
            const numShapes = 4 + Math.floor(Math.random() * 4);

            for (let i = 0; i < numShapes; i++) {
                const sRamp = shapeRamps[Math.floor(Math.random() * shapeRamps.length)];
                const sColor = sRamp[sRamp.length - 1];

                const shapeType = Math.floor(Math.random() * 3);
                const cx = Math.floor(Math.random() * width);
                const cy = Math.floor(Math.random() * height);
                const rx = 3 + Math.floor(Math.random() * (width * 0.22));
                const ry = 3 + Math.floor(Math.random() * (height * 0.22));

                for (let y = 0; y < height; y++) {
                    for (let x = 0; x < width; x++) {
                        let inShape = false;
                        if (shapeType === 0) {
                            if (Math.abs(x - cx) <= rx && Math.abs(y - cy) <= ry) inShape = true;
                        } else if (shapeType === 1) {
                            if (((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1.0) inShape = true;
                        } else if (shapeType === 2) {
                            if (Math.abs(x - cx) / rx + Math.abs(y - cy) / ry <= 1.0) inShape = true;
                        }

                        if (inShape) grid[y][x] = sColor;
                    }
                }
            }
        }

        return grid;
    },

    generateCeilingTiles: function(data, size, currentMode, pal, cfg, applyBright) {
        const gridMode = cfg.ceilingGrid || '2x2';
        const pittingDensity = (cfg.ceilingPitting || 30) / 100;
        const hasVent = cfg.ceilingHasVent !== false;
        const ventWidthPct = (cfg.ceilingVentWidth || 30) / 100;

        const grayRamp = pal.ramps.gray;
        const darkGrayRamp = pal.ramps.darkGray;
        const tileBase = grayRamp[grayRamp.length - 1];
        const tilePit = grayRamp[Math.max(0, grayRamp.length - 3)];
        const gridFrame = grayRamp[Math.floor(grayRamp.length / 2)];
        const shadowColor = darkGrayRamp[1] || pal.black;

        const gridDivs = (gridMode === '2x2') ? 2 : 1;
        const panelSize = size / gridDivs;

        for (let y = 0; y < size; y++) {
            for (let x = 0; x < size; x++) {
                const idx = (y * size + x) * 4;

                const lx = x % Math.floor(panelSize);
                const ly = y % Math.floor(panelSize);

                const isFrameX = (lx === 0 || lx === Math.floor(panelSize) - 1);
                const isFrameY = (ly === 0 || ly === Math.floor(panelSize) - 1);

                if (isFrameX || isFrameY) {
                    setPixel(data, idx, applyBright(gridFrame));
                } else if (lx === 1 || ly === 1) {
                    setPixel(data, idx, applyBright(shadowColor));
                } else {
                    const noise = (Math.sin(x * 12.9898 + y * 78.233) * 43758.5453) % 1;
                    const isPit = Math.abs(noise) < pittingDensity * 0.35;
                    setPixel(data, idx, applyBright(isPit ? tilePit : tileBase));
                }
            }
        }

        if (hasVent) {
            const ventW = Math.floor(size * ventWidthPct);
            const ventH = Math.floor(size * 0.65);
            const vx1 = Math.floor((size - ventW) / 2);
            const vy1 = Math.floor((size - ventH) / 2);
            const vx2 = vx1 + ventW - 1;
            const vy2 = vy1 + ventH - 1;

            const ventOuterBorder = applyBright(grayRamp[grayRamp.length - 1]);
            const ventMetalFrame = applyBright(grayRamp[Math.floor(grayRamp.length / 2)]);
            const ventDarkCavity = applyBright(pal.black);
            const ventSlatMesh = applyBright(grayRamp[1]);

            for (let y = vy1; y <= vy2; y++) {
                for (let x = vx1; x <= vx2; x++) {
                    const idx = (y * size + x) * 4;

                    const relX = x - vx1;
                    const relY = y - vy1;

                    const isOuterBorder = (relX === 0 || relX === ventW - 1 || relY === 0 || relY === ventH - 1);
                    const isInnerFrame = (relX === 1 || relX === ventW - 2 || relY === 1 || relY === ventH - 2);

                    if (isOuterBorder) {
                        setPixel(data, idx, ventOuterBorder);
                    } else if (isInnerFrame) {
                        setPixel(data, idx, ventMetalFrame);
                    } else {
                        const isHorizSlat = (relY % 3 === 0);
                        const isVertSlat = (relX % 3 === 0);

                        if (isHorizSlat || isVertSlat) {
                            setPixel(data, idx, ventSlatMesh);
                        } else {
                            setPixel(data, idx, ventDarkCavity);
                        }
                    }
                }
            }
        }
    },

    generateMarbleSurface: function(data, size, currentMode, pal, cfg, applyBright) {
        const rampKey = cfg.marbleRamp || 'gray';
        const activeRamp = pal.ramps[rampKey] || pal.ramps.gray;
        const veinFreq = cfg.marbleVeins || 8;
        const turbulence = (cfg.marbleTurbulence || 60) / 100;
        const isSeamless = cfg.marbleSeamless !== false;

        const turbFreq = isSeamless ? Math.max(1, Math.round(turbulence * 4)) : turbulence * 2;
        const diagFreq = isSeamless ? Math.max(1, Math.round(veinFreq * 1.5)) : veinFreq * 1.5;

        for (let y = 0; y < size; y++) {
            for (let x = 0; x < size; x++) {
                const idx = (y * size + x) * 4;

                const u = x / size;
                const v = y / size;

                let n1, n2, n3, totalWarp;

                if (isSeamless) {
                    n1 = Math.sin(u * Math.PI * 2 * veinFreq + Math.sin(v * Math.PI * 2 * turbFreq) * Math.PI * 2 * turbulence);
                    n2 = Math.cos(v * Math.PI * 2 * veinFreq + Math.cos(u * Math.PI * 2 * turbFreq) * Math.PI * 2 * turbulence);
                    n3 = Math.sin((u + v) * Math.PI * 2 * diagFreq);
                } else {
                    n1 = Math.sin(u * Math.PI * 2 * veinFreq + v * Math.PI * 4 * turbulence);
                    n2 = Math.cos(v * Math.PI * 2 * veinFreq + u * Math.PI * 4 * turbulence);
                    n3 = Math.sin((u + v) * Math.PI * 3 * veinFreq);
                }

                totalWarp = (n1 + n2 + n3) / 3.0;
                
                let veinIntensity;
                if (isSeamless) {
                    veinIntensity = Math.sin(u * Math.PI * 2 * veinFreq + totalWarp * turbulence * 3.5 * Math.PI);
                } else {
                    veinIntensity = Math.sin((u * veinFreq + totalWarp * turbulence * 3.5) * Math.PI);
                }

                veinIntensity = Math.abs(veinIntensity);
                veinIntensity = Math.pow(veinIntensity, 0.45);

                setPixel(data, idx, applyBright(sampleRamp(activeRamp, veinIntensity, currentMode)));
            }
        }
    },

    generateBellObject: function(data, size, currentMode, pal, cfg, applyBright) {
        const scalePct = (cfg.bellScale || 80) / 100;
        const rampKey = cfg.bellColorRamp || 'yellow';
        const activeRamp = pal.ramps[rampKey] || pal.ramps.yellow;

        const cx = size / 2;
        const cy = size / 2;
        const maxW = size * scalePct * 0.85;
        const totalH = size * scalePct * 0.85;

        const topY = cy - totalH / 2;
        const bottomY = cy + totalH / 2;

        const lxOffset = ((cfg.bellLightX || -30) / 100) * (size / 2);
        const lyOffset = ((cfg.bellLightY || -30) / 100) * (size / 2);
        const lightX = cx + lxOffset;
        const lightY = topY + lyOffset;

        const loopH = totalH * 0.20;
        const loopW = maxW * 0.32;
        const loopCenterY = topY + loopH / 2;

        const domeTopY = topY + loopH * 0.65;
        const cavityY = bottomY - totalH * 0.12;
        const cavityRx = maxW * 0.38;
        const cavityRy = totalH * 0.12;

        const lipRx = maxW * 0.46;
        const lipRy = totalH * 0.18;

        const clapperY = cavityY + cavityRy * 0.2;
        const clapperR = maxW * 0.085;

        function evalPart(px, py) {
            const dx = px - cx;

            if (dx * dx + (py - clapperY) * (py - clapperY) <= clapperR * clapperR) {
                return { part: 'clapper' };
            }

            const ovX = dx / cavityRx;
            const ovY = (py - cavityY) / cavityRy;
            if (ovX * ovX + ovY * ovY <= 1.0) {
                return { part: 'cavity' };
            }

            const lipX = dx / lipRx;
            const lipY = (py - cavityY) / lipRy;
            if (lipX * lipX + lipY * lipY <= 1.0) {
                return { part: 'body', relX: dx / lipRx };
            }

            if (py >= domeTopY && py <= bottomY) {
                const t = (py - domeTopY) / (bottomY - domeTopY);
                const minW = maxW * 0.22;
                const maxW_half = maxW * 0.46;
                const curW = minW + (maxW_half - minW) * Math.pow(t, 2.2);

                if (Math.abs(dx) <= curW) {
                    return { part: 'body', relX: dx / curW };
                }
            }

            if (py >= topY && py <= domeTopY + totalH * 0.04) {
                const outX = dx / (loopW / 2);
                const outY = (py - loopCenterY) / (loopH / 2);

                const inX = dx / (loopW * 0.45 / 2);
                const inY = (py - loopCenterY) / (loopH * 0.45 / 2);

                if ((outX * outX + outY * outY <= 1.0) && (inX * inX + inY * inY >= 1.0)) {
                    return { part: 'loop', relX: dx / (loopW / 2) };
                }
            }

            return null;
        }

        for (let y = 0; y < size; y++) {
            for (let x = 0; x < size; x++) {
                const idx = (y * size + x) * 4;
                const hit = evalPart(x, y);

                if (!hit) {
                    data[idx + 3] = 0;
                    continue;
                }

                const rHit = evalPart(x + 1, y);
                const lHit = evalPart(x - 1, y);
                const tHit = evalPart(x, y - 1);
                const bHit = evalPart(x, y + 1);

                if (!rHit || !lHit || !tHit || !bHit) {
                    setPixel(data, idx, applyBright(pal.black));
                    continue;
                }

                if (hit.part === 'cavity') {
                    const darkCavityColor = [45, 25, 25];
                    setPixel(data, idx, applyBright(findNearestInRamp(darkCavityColor, pal.ramps.darkGray || pal.ramps.gray)));
                } 
                else if (hit.part === 'clapper') {
                    const ldx = x - lightX;
                    const ldy = y - lightY;
                    const distFromLight = Math.sqrt(ldx * ldx + ldy * ldy);
                    let intensity = 1.0 - Math.min(1.0, distFromLight / (size * 0.7));
                    intensity = Math.pow(intensity, 1.3);

                    setPixel(data, idx, applyBright(sampleRamp(activeRamp, intensity, currentMode)));
                } 
                else if (hit.part === 'loop' || hit.part === 'body') {
                    const ldx = x - lightX;
                    const ldy = y - lightY;
                    const distFromLight = Math.sqrt(ldx * ldx + ldy * ldy);
                    let intensity = 1.0 - Math.min(1.0, distFromLight / (size * 0.85));
                    intensity = Math.pow(intensity, 1.2);

                    if (hit.part === 'body') {
                        if (hit.relX > -0.85 && hit.relX < -0.35) {
                            intensity = Math.min(1.0, intensity * 1.55);
                        } else if (hit.relX > 0.25) {
                            intensity *= (1.0 - (hit.relX - 0.25) * 0.75);
                        }
                    }

                    setPixel(data, idx, applyBright(sampleRamp(activeRamp, intensity, currentMode)));
                }
            }
        }
    },

    generateCubeObject: function(data, size, currentMode, pal, cfg, applyBright) {
        const scalePct = (cfg.cubeScale || 65) / 100;
        const rx = ((cfg.cubeRotX || 25) * Math.PI) / 180;
        const ry = ((cfg.cubeRotY || -35) * Math.PI) / 180;
        const rz = ((cfg.cubeRotZ || 0) * Math.PI) / 180;

        const rampKey = cfg.cubeColorRamp || 'blue';
        const activeRamp = pal.ramps[rampKey] || pal.ramps.blue;

        const lx = (cfg.cubeLightX || -40) / 100;
        const ly = (cfg.cubeLightY || -50) / 100;
        const lz = (cfg.cubeLightZ || 60) / 100;

        const lightLen = Math.sqrt(lx * lx + ly * ly + lz * lz) || 1.0;
        const L = [lx / lightLen, ly / lightLen, lz / lightLen];

        const halfSize = (size / 2) * scalePct;
        const center = size / 2;

        const localVertices = [
            [-1, -1, -1], [ 1, -1, -1], [ 1,  1, -1], [-1,  1, -1],
            [-1, -1,  1], [ 1, -1,  1], [ 1,  1,  1], [-1,  1,  1]
        ];

        function rotate3D(v) {
            let x = v[0], y = v[1], z = v[2];

            let y1 = y * Math.cos(rx) - z * Math.sin(rx);
            let z1 = y * Math.sin(rx) + z * Math.cos(rx);

            let x2 = x * Math.cos(ry) + z1 * Math.sin(ry);
            let z2 = -x * Math.sin(ry) + z1 * Math.cos(ry);

            let x3 = x2 * Math.cos(rz) - y1 * Math.sin(rz);
            let y3 = x2 * Math.sin(rz) + y1 * Math.cos(rz);

            return [x3, y3, z2];
        }

        const transformedVerts = localVertices.map(v => {
            const r = rotate3D(v);
            return [center + r[0] * halfSize, center + r[1] * halfSize, r[2] * halfSize];
        });

        const faces = [
            { verts: [0, 1, 2, 3], norm: [0, 0, -1] },
            { verts: [5, 4, 7, 6], norm: [0, 0,  1] },
            { verts: [4, 0, 3, 7], norm: [-1, 0, 0] },
            { verts: [1, 5, 6, 2], norm: [ 1, 0, 0] },
            { verts: [4, 5, 1, 0], norm: [0, -1, 0] },
            { verts: [3, 2, 6, 7], norm: [0,  1, 0] }
        ];

        const projectedFaces = faces.map(f => {
            const rotatedNorm = rotate3D(f.norm);
            const pts = f.verts.map(idx => transformedVerts[idx]);
            const avgZ = pts.reduce((sum, p) => sum + p[2], 0) / 4;

            const dot = -(rotatedNorm[0] * L[0] + rotatedNorm[1] * L[1] + rotatedNorm[2] * L[2]);
            const intensity = Math.max(0.1, Math.min(1.0, (dot + 1.0) / 2.0));

            return {
                pts: pts.map(p => [p[0], p[1]]),
                avgZ,
                normZ: rotatedNorm[2],
                intensity
            };
        }).filter(f => f.normZ < 0);

        projectedFaces.sort((a, b) => a.avgZ - b.avgZ);

        function pointInPoly(pt, poly) {
            let inside = false;
            for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
                const xi = poly[i][0], yi = poly[i][1];
                const xj = poly[j][0], yj = poly[j][1];
                const intersect = ((yi > pt[1]) !== (yj > pt[1])) && (pt[0] < (xj - xi) * (pt[1] - yi) / (yj - yi || 0.00001) + xi);
                if (intersect) inside = !inside;
            }
            return inside;
        }

        function distToSegment(p, p1, p2) {
            const l2 = (p2[0] - p1[0]) ** 2 + (p2[1] - p1[1]) ** 2;
            if (l2 === 0) return Math.hypot(p[0] - p1[0], p[1] - p1[1]);
            let t = ((p[0] - p1[0]) * (p2[0] - p1[0]) + (p[1] - p1[1]) * (p2[1] - p1[1])) / l2;
            t = Math.max(0, Math.min(1, t));
            return Math.hypot(p[0] - (p1[0] + t * (p2[0] - p1[0])), p[1] - (p1[1] + t * (p2[1] - p1[1])));
        }

        for (let y = 0; y < size; y++) {
            for (let x = 0; x < size; x++) {
                const idx = (y * size + x) * 4;
                const pt = [x + 0.5, y + 0.5];

                let hitFace = null;
                for (let i = projectedFaces.length - 1; i >= 0; i--) {
                    if (pointInPoly(pt, projectedFaces[i].pts)) {
                        hitFace = projectedFaces[i];
                        break;
                    }
                }

                if (!hitFace) {
                    data[idx + 3] = 0;
                    continue;
                }

                let isEdge = false;
                for (let f of projectedFaces) {
                    for (let i = 0; i < f.pts.length; i++) {
                        const p1 = f.pts[i];
                        const p2 = f.pts[(i + 1) % f.pts.length];
                        if (distToSegment(pt, p1, p2) < 0.85) {
                            isEdge = true;
                            break;
                        }
                    }
                    if (isEdge) break;
                }

                if (isEdge) {
                    setPixel(data, idx, applyBright(pal.black));
                } else {
                    setPixel(data, idx, applyBright(sampleRamp(activeRamp, hitFace.intensity, currentMode)));
                }
            }
        }
    },

    generateCharacterTop: function(data, size, currentMode, pal, cfg, applyBright) {
        const rawViewDir = parseInt(cfg.topView || 0);
        const isFlatLighting = cfg.topFlatLighting === true;
        const numThreads = parseInt(cfg.topThreads || 6);
        const threadOffset = (cfg.topThreadOffset || 0) / 100;

        const greyRamp = pal.ramps.gray;
        const darkGreyRamp = pal.ramps.darkGray;
        const yellowRamp = pal.ramps.yellow;
        const redRamp = pal.ramps.red;

        const lxOffset = ((cfg.topLightX || -30) / 100) * (size/2);
        const lyOffset = ((cfg.topLightY || -30) / 100) * (size/2);
        const lightX = size/2 + lxOffset;
        const lightY = size/2 + lyOffset;

        const isRightView = (rawViewDir === 3);
        const effectiveViewDir = isRightView ? 1 : rawViewDir;

        function getCharacterDistance(px, py) {
            const evalX = isRightView ? (size - px) : px;
            const center = size / 2;
            
            const headCenterY = size * 0.28;
            const torsoTopY = size * 0.36;
            const torsoBottomY = size * 0.58;
            const bottomY = size * 0.92;

            const headRadius = size * 0.14;
            const headScaleX = 0.85;
            const hdx = (evalX - center) / headScaleX;
            const hdy = (py - headCenterY);
            const distHead = Math.sqrt(hdx * hdx + hdy * hdy) - headRadius;

            let isEyeRegion = false;
            if (distHead < 0) {
                const localX = evalX - center;
                const localY = py - headCenterY;
                const eyeWidth = size * 0.05;
                const eyeHeight = size * 0.09;
                const eyeYCenter = -size * 0.01;

                if (effectiveViewDir === 0) {
                    const lXCenter = -size * 0.07;
                    const lSlantY = localY - (localX - lXCenter) * 0.45;
                    const distLeftEye = Math.max(Math.abs(localX - lXCenter) - eyeWidth*0.5, Math.abs(lSlantY - eyeYCenter) - eyeHeight*0.5);

                    const rXCenter = size * 0.07;
                    const rSlantY = localY + (localX - rXCenter) * 0.45;
                    const distRightEye = Math.max(Math.abs(localX - rXCenter) - eyeWidth*0.5, Math.abs(rSlantY - rXCenter) - eyeHeight*0.5);

                    if (distLeftEye < 0 || distRightEye < 0) isEyeRegion = true;
                } 
                else if (effectiveViewDir === 1) {
                    const sideXCenter = -size * 0.02; 
                    const sideSlantY = localY - (localX - sideXCenter) * 0.45;
                    const distSideEye = Math.max(Math.abs(localX - sideXCenter) - eyeWidth*0.5, Math.abs(sideSlantY - eyeYCenter) - eyeHeight*0.5);
                    if (distSideEye < 0) isEyeRegion = true;
                }
            }

            const torsoW = size * 0.15;
            const torsodx = Math.abs(evalX - center);
            let distTorso = 100.0;
            if (py >= torsoTopY && py <= torsoBottomY) {
                distTorso = torsodx - torsoW;
            }

            const gloveRadius = size * 0.085;
            const gloveY = torsoTopY + size * 0.15;
            let distGloves = 100.0;

            if (effectiveViewDir === 0 || effectiveViewDir === 2) {
                const gloveLX = center - size * 0.17;
                const gloveRX = center + size * 0.17;
                const distGloveL = Math.sqrt((evalX - gloveLX) ** 2 + (py - gloveY) ** 2) - gloveRadius;
                const distGloveR = Math.sqrt((evalX - gloveRX) ** 2 + (py - gloveY) ** 2) - gloveRadius;
                distGloves = Math.min(distGloveL, distGloveR);
            } else if (effectiveViewDir === 1) {
                const gloveCenterX = center - size * 0.06;
                distGloves = Math.sqrt((evalX - gloveCenterX) ** 2 + (py - gloveY) ** 2) - gloveRadius;
            }

            let isYellowTriangle = false;
            if (distTorso < 0 && py >= torsoTopY && py <= torsoBottomY) {
                if (effectiveViewDir === 0) {
                    const normY = (py - torsoTopY) / (torsoBottomY - torsoTopY);
                    const triHalfWidth = (torsoW * 0.95) * (1.0 - normY);
                    if (torsodx <= triHalfWidth) isYellowTriangle = true;
                } 
                else if (effectiveViewDir === 1) {
                    const normY = (py - torsoTopY) / (torsoBottomY - torsoTopY);
                    const frontX = center - torsoW;
                    const sliverW = (size * 0.04) * (1.0 - normY);
                    if (evalX >= frontX && evalX <= frontX + sliverW) isYellowTriangle = true;
                }
            }

            const topMaxRadius = torsoW;
            const topConeHeight = bottomY - torsoBottomY;
            const tdx = evalX - center;
            const tdy = py - torsoBottomY;
            
            let distCone = 100.0;
            let normalizedH = 0.0;
            if (py >= torsoBottomY && py <= bottomY) {
                normalizedH = tdy / topConeHeight;
                const topRadiusH = topMaxRadius * (1.0 - normalizedH);
                distCone = Math.abs(tdx) - topRadiusH;
            }

            return { distHead, isEyeRegion, distTorso, isYellowTriangle, distGloves, distCone, normalizedH, tdx };
        }

        for (let y = 0; y < size; y++) {
            for (let x = 0; x < size; x++) {
                const idx = (y * size + x) * 4;
                const { distHead, isEyeRegion, distTorso, isYellowTriangle, distGloves, distCone, normalizedH, tdx } = getCharacterDistance(x, y);

                let distChar = Math.min(distHead, distTorso, distGloves, distCone);

                if (effectiveViewDir === 2) {
                    if (distTorso < 0) {
                        distChar = distTorso;
                    } else if (distHead < 0) {
                        distChar = distHead;
                    } else if (distCone < 0) {
                        distChar = distCone;
                    } else {
                        distChar = Math.min(distHead, distTorso, distGloves, distCone);
                    }
                } else {
                    if (distGloves < 0) distChar = distGloves;
                }

                if (distChar > 0.5) {
                    data[idx + 3] = 0;
                    continue;
                }

                if (distChar >= -0.5) {
                    setPixel(data, idx, applyBright(pal.black));
                    continue;
                }

                let intensity = 1.0;
                if (!isFlatLighting) {
                    const ldx = x - lightX;
                    const ldy = y - lightY;
                    const distFromLight = Math.sqrt(ldx * ldx + ldy * ldy);
                    const maxDist = size * 0.9;
                    intensity = 1.0 - Math.min(1.0, distFromLight / maxDist);
                    intensity = Math.pow(intensity, 1.3);
                } else {
                    intensity = 0.55;
                }

                if (distChar === distHead) {
                    if (isEyeRegion) {
                        setPixel(data, idx, applyBright(sampleRamp(redRamp, intensity, currentMode)));
                    } else {
                        setPixel(data, idx, applyBright(sampleRamp(greyRamp, intensity, currentMode)));
                    }
                } else if (distChar === distGloves) {
                    setPixel(data, idx, applyBright(sampleRamp(darkGreyRamp, intensity, currentMode)));
                } else if (distChar === distTorso) {
                    const torsoRamp = isYellowTriangle ? yellowRamp : greyRamp;
                    setPixel(data, idx, applyBright(sampleRamp(torsoRamp, intensity, currentMode)));
                } else if (distChar === distCone) {
                    const spiralOffset = threadOffset * Math.PI * 2;
                    const threadAngle = effectiveViewDir * Math.PI / 2 + Math.atan2(tdx, normalizedH) * numThreads + normalizedH * numThreads * Math.PI * 0.8;
                    
                    const isThreadLine = Math.abs(Math.sin(threadAngle + spiralOffset)) > 0.92;
                    const finalIntensity = isThreadLine ? intensity * 0.4 : intensity;
                    
                    setPixel(data, idx, applyBright(sampleRamp(greyRamp, finalIntensity, currentMode)));
                }
            }
        }
    },

    generateCatfoodObject: function(data, size, currentMode, pal, cfg, applyBright) {
        const scalePct = (cfg.catfoodSize || 75) / 100;
        const lobeRoundness = (cfg.catfoodLobeRound || 20) / 100;
        const porosity = (cfg.catfoodPorosity || 35) / 100;
        const rampKey = cfg.catfoodColorRamp || 'brown';
        const activeRamp = pal.ramps[rampKey] || pal.ramps.brown;

        const center = size / 2;
        const outerRadius = (size / 2) * scalePct * 0.85;
        const lobeRadius = outerRadius * (0.35 + lobeRoundness * 0.35);
        const centerOffset = outerRadius * 0.55;

        const lobeAngles = [-Math.PI / 2, -Math.PI / 2 + (Math.PI * 2 / 3), -Math.PI / 2 + (Math.PI * 4 / 3)];
        const lobeCenters = lobeAngles.map(ang => ({
            x: center + Math.cos(ang) * centerOffset,
            y: center + Math.sin(ang) * centerOffset
        }));

        const lxOffset = ((cfg.catfoodLightX || -30) / 100) * outerRadius;
        const lyOffset = ((cfg.catfoodLightY || -30) / 100) * outerRadius;
        const lightX = center + lxOffset;
        const lightY = center + lyOffset;

        function getKibbleDistance(px, py) {
            let minDistToLobe = Infinity;
            for (let i = 0; i < 3; i++) {
                const ldx = px - lobeCenters[i].x;
                const ldy = py - lobeCenters[i].y;
                const dist = Math.sqrt(ldx * ldx + ldy * ldy);
                if (dist < minDistToLobe) minDistToLobe = dist;
            }

            const cdx = px - center;
            const cdy = py - center;
            const distToCenter = Math.sqrt(cdx * cdx + cdy * cdy);

            const hubRadius = centerOffset * 0.95;
            const shapeValue = Math.min(distToCenter - hubRadius, minDistToLobe - lobeRadius);
            return { shapeValue, distToCenter };
        }

        for (let y = 0; y < size; y++) {
            for (let x = 0; x < size; x++) {
                const idx = (y * size + x) * 4;
                const { shapeValue } = getKibbleDistance(x, y);

                if (shapeValue > 1.5) {
                    data[idx + 3] = 0;
                    continue;
                }

                if (shapeValue >= -0.5) {
                    setPixel(data, idx, applyBright(pal.black));
                    continue;
                }

                const ldx = x - lightX;
                const ldy = y - lightY;
                const distFromLight = Math.sqrt(ldx * ldx + ldy * ldy);
                const maxDist = outerRadius * 2.3;

                let intensity = 1.0 - Math.min(1.0, distFromLight / maxDist);
                intensity = Math.pow(intensity, 1.2);

                const borderDist = Math.abs(shapeValue);
                const bevelFactor = Math.min(1.0, borderDist / (lobeRadius * 0.75));
                intensity *= (0.55 + bevelFactor * 0.45);

                if (porosity > 0) {
                    const noise = (Math.sin(x * 12.9898 + y * 78.233) * 43758.5453) % 1;
                    const pDelta = (noise - 0.5) * porosity * 0.45;
                    intensity = Math.max(0, Math.min(1.0, intensity + pDelta));
                }

                setPixel(data, idx, applyBright(sampleRamp(activeRamp, intensity, currentMode)));
            }
        }
    },

    generateWater: function(data, size, currentMode, pal, cfg, applyBright) {
        const algo = cfg.waterAlgorithm || 'typeB';
        const theme = cfg.waterTheme || 'blue';
        const rawScale = cfg.waterScale || 10;
        const turbulence = (cfg.waterTurbulence || 50) / 100;
        const foamDensity = (cfg.waterFoam || 25) / 100;
        const isSeamless = cfg.waterSeamless !== false;

        let ramp = pal.ramps.blue;
        if (theme === 'teal') ramp = pal.ramps.teal;
        else if (theme === 'swamp') ramp = pal.ramps.brown;
        else if (theme === 'lava') ramp = pal.ramps.red;
        else if (theme === 'toxic') ramp = pal.ramps.green;
        else if (theme === 'purple') ramp = pal.ramps.purple;

        const gridCells = isSeamless ? Math.max(2, Math.round(rawScale * 0.3)) : Math.max(2, Math.floor(rawScale * 0.3));
        const pointSeeds = [];
        for (let gy = 0; gy < gridCells; gy++) {
            pointSeeds[gy] = [];
            for (let gx = 0; gx < gridCells; gx++) {
                const hash1 = Math.sin((gx + 1) * 12.9898 + (gy + 1) * 78.233) * 43758.5453;
                const hash2 = Math.cos((gx + 1) * 23.1407 + (gy + 1) * 45.1931) * 21901.3109;
                pointSeeds[gy][gx] = {
                    x: (gx + (Math.abs(hash1) % 1) * 0.8 + 0.1) / gridCells,
                    y: (gy + (Math.abs(hash2) % 1) * 0.8 + 0.1) / gridCells
                };
            }
        }

        for (let y = 0; y < size; y++) {
            for (let x = 0; x < size; x++) {
                const idx = (y * size + x) * 4;
                const u = x / size;
                const v = y / size;

                let intensity = 0.5;

                if (algo === 'typeA') {
                    const freqX = isSeamless ? Math.max(1, Math.round(rawScale * 0.4)) : rawScale * 0.25;
                    const freqY = isSeamless ? Math.max(1, Math.round(rawScale * 0.4)) : rawScale * 0.25;

                    const nx = u * Math.PI * 2 * freqX;
                    const ny = v * Math.PI * 2 * freqY;

                    let w1 = Math.sin(nx + Math.sin(ny) * turbulence);
                    let w2 = Math.cos(ny + Math.cos(nx) * turbulence);
                    let w3 = Math.sin(nx + ny);

                    intensity = ((w1 + w2 + w3) / 3.0 + 1.0) / 2.0;
                }
                else if (algo === 'typeB') {
                    let minDist1 = 100.0;
                    let minDist2 = 100.0;

                    const cellU = u * gridCells;
                    const cellV = v * gridCells;
                    const currentGX = Math.floor(cellU);
                    const currentGY = Math.floor(cellV);

                    for (let dy = -1; dy <= 1; dy++) {
                        for (let dx = -1; dx <= 1; dx++) {
                            let neighborGX = currentGX + dx;
                            let neighborGY = currentGY + dy;

                            let offsetX = 0;
                            let offsetY = 0;

                            if (isSeamless) {
                                if (neighborGX < 0) { neighborGX += gridCells; offsetX = -1; }
                                if (neighborGX >= gridCells) { neighborGX -= gridCells; offsetX = 1; }
                                if (neighborGY < 0) { neighborGY += gridCells; offsetY = -1; }
                                if (neighborGY >= gridCells) { neighborGY -= gridCells; offsetY = 1; }
                            } else {
                                if (neighborGX < 0 || neighborGX >= gridCells || neighborGY < 0 || neighborGY >= gridCells) continue;
                            }

                            const pt = pointSeeds[neighborGY][neighborGX];
                            const px = pt.x + offsetX;
                            const py = pt.y + offsetY;

                            const dist = Math.sqrt((u - px) ** 2 + (v - py) ** 2);
                            if (dist < minDist1) {
                                minDist2 = minDist1;
                                minDist1 = dist;
                            } else if (dist < minDist2) {
                                minDist2 = dist;
                            }
                        }
                    }

                    let causticEdge = (minDist2 - minDist1) * (gridCells * 1.8);
                    causticEdge = Math.pow(Math.max(0, 1.0 - causticEdge), 2.5 + turbulence * 3.0);
                    intensity = Math.max(0.0, Math.min(1.0, causticEdge));
                }
                else if (algo === 'typeC') {
                    const cycles = isSeamless ? Math.max(1, Math.round(rawScale * 0.3)) : rawScale * 0.3;
                    const angX = u * Math.PI * 2 * cycles;
                    const angY = v * Math.PI * 2 * cycles;

                    const warpX = Math.sin(angY * 1.5) * turbulence * 2.0;
                    const warpY = Math.cos(angX * 1.5) * turbulence * 2.0;

                    const wave1 = Math.sin(angX + warpX);
                    const wave2 = Math.cos(angY + warpY);
                    const wave3 = Math.sin((angX + angY) * 0.5 + warpX);

                    intensity = Math.pow(((wave1 + wave2 + wave3) / 3.0 + 1.0) / 2.0, 1.3);
                }

                let pixelColor = sampleRamp(ramp, intensity, currentMode);

                if (intensity > (1.0 - foamDensity * 0.45)) {
                    const foamHash = isSeamless ? (Math.sin(x * 12.9898 + y * 78.233) * 43758.5453) % 1 : Math.random();
                    if (Math.abs(foamHash) > 0.25) {
                        pixelColor = (theme === 'lava') ? pal.ramps.yellow[pal.ramps.yellow.length - 1] : pal.ramps.gray[pal.ramps.gray.length - 1];
                    }
                }

                setPixel(data, idx, applyBright(pixelColor));
            }
        }
    },

    generateElectronicsWall: function(data, size, currentMode, pal, cfg, applyBright) {
        const bgMode = cfg.electronicsBgMode || 'solid';
        const bgRampKey = cfg.electronicsBgRamp || 'chassisDark';
        const panelRampKey = cfg.electronicsPanelRamp || 'blue';
        const frameIdx = cfg.animFrame || 0;

        const bgRamp = (bgRampKey === 'chassisDark') ? pal.ramps.gray : (pal.ramps[bgRampKey] || pal.ramps.gray);
        const panelRamp = pal.ramps[panelRampKey] || pal.ramps.blue;

        const densityPct = (cfg.electronicsDensity || 70) / 100;
        const wireDensityPct = (cfg.electronicsWireDensity || 60) / 100;

        let enabled = cfg.enabledComponents;
        if (typeof enabled === 'string') enabled = enabled.split(',');
        if (!Array.isArray(enabled) || enabled.length === 0) {
            enabled = ['screenCRT', 'screenNoise', 'screenOsc', 'buttons', 'vuMeter'];
        }

        for (let y = 0; y < size; y++) {
            for (let x = 0; x < size; x++) {
                const idx = (y * size + x) * 4;
                if (bgMode === 'solid') {
                    setPixel(data, idx, applyBright(bgRamp[0]));
                } else if (bgMode === 'textured') {
                    const normX = x / size;
                    const normY = y / size;
                    const distFromLight = Math.sqrt(normX * normX + normY * normY);

                    let lightFactor = 1.0 - (distFromLight * 0.65);
                    const noiseScale = currentMode === 'highcolor' ? 0.04 : 0.15;
                    const noise = (Math.sin(x * 12.9898 + y * 78.233) * 43758.5453) % 1 * noiseScale;
                    lightFactor = Math.max(0, Math.min(1, lightFactor + noise));

                    setPixel(data, idx, applyBright(sampleRamp(bgRamp, lightFactor, currentMode)));
                }
            }
        }

        const padding = 1;
        const usableWidth = size - (padding * 2);
        const usableHeight = size - (padding * 2);

        const minGrid = 6;
        const gridCols = Math.floor(usableWidth / minGrid);
        const gridRows = Math.floor(usableHeight / minGrid);

        const occupied = Array(gridRows).fill().map(() => Array(gridCols).fill(false));
        const panels = [];

        for (let r = 0; r < gridRows; r++) {
            for (let c = 0; c < gridCols; c++) {
                if (occupied[r][c]) continue;
                if (Math.sin(c * 12.9898 + r * 78.233) > (densityPct * 2 - 1)) continue;

                const maxW = Math.min(5, gridCols - c);
                const maxH = Math.min(5, gridRows - r);
                const wUnits = Math.floor(2 + (Math.abs(Math.sin(r * 43.23)) % 1) * (maxW - 1));
                const hUnits = Math.floor(2 + (Math.abs(Math.cos(c * 21.12)) % 1) * (maxH - 1));

                let areaFree = true;
                for (let dr = 0; dr < hUnits; dr++) {
                    for (let dc = 0; dc < wUnits; dc++) {
                        if (r + dr >= gridRows || c + dc >= gridCols || occupied[r + dr][c + dc]) {
                            areaFree = false;
                            break;
                        }
                    }
                    if (!areaFree) break;
                }

                if (areaFree) {
                    for (let dr = 0; dr < hUnits; dr++) {
                        for (let dc = 0; dc < wUnits; dc++) {
                            occupied[r + dr][c + dc] = true;
                        }
                    }

                    const px = padding + c * minGrid;
                    const py = padding + r * minGrid;
                    const pw = wUnits * minGrid - 1;
                    const ph = hUnits * minGrid - 1;

                    panels.push({ x: px, y: py, w: pw, h: ph, cx: px + Math.floor(pw/2), cy: py + Math.floor(ph/2) });
                }
            }
        }

        const wireRampKeys = ['red', 'blue', 'yellow', 'teal', 'green'];
        panels.forEach((p1, i) => {
            if ((Math.abs(Math.sin(i * 19.82)) % 1) < wireDensityPct && panels.length > 1) {
                const p2 = panels[(i + 1) % panels.length];
                const wireRamp = pal.ramps[wireRampKeys[i % wireRampKeys.length]];
                const wireColor = applyBright(wireRamp[2] || wireRamp[1]);

                let midX = p1.cx;
                let midY = p2.cy;

                const startY = Math.min(p1.cy, midY);
                const endY = Math.max(p1.cy, midY);
                for (let y = startY; y <= endY; y++) {
                    if (midX >= padding && midX < size - padding && y >= padding && y < size - padding) {
                        const idx = (y * size + midX) * 4;
                        setPixel(data, idx, wireColor);
                    }
                }

                const startX = Math.min(midX, p2.cx);
                const endX = Math.max(midX, p2.cx);
                for (let x = startX; x <= endX; x++) {
                    if (x >= padding && x < size - padding && p2.cy >= padding && p2.cy < size - padding) {
                        const idx = (p2.cy * size + x) * 4;
                        setPixel(data, idx, wireColor);
                    }
                }
            }
        });

        const activeCompPool = enabled.filter(c => c !== 'empty');
        const allowEmpty = enabled.includes('empty');

        panels.forEach((p, pIdx) => {
            const bodyColor = applyBright(panelRamp[1]);
            const highlightColor = applyBright(pal.ramps.gray[pal.ramps.gray.length - 1]);
            const shadowColor = applyBright(pal.black);

            for (let y = p.y; y < p.y + p.h; y++) {
                for (let x = p.x; x < p.x + p.w; x++) {
                    if (x >= size - padding || y >= size - padding || x < padding || y < padding) continue;
                    const idx = (y * size + x) * 4;

                    const isTop = (y === p.y);
                    const isLeft = (x === p.x);
                    const isBottom = (y === p.y + p.h - 1);
                    const isRight = (x === p.x + p.w - 1);

                    if (isTop || isLeft) setPixel(data, idx, highlightColor);
                    else if (isBottom || isRight) setPixel(data, idx, shadowColor);
                    else setPixel(data, idx, bodyColor);
                }
            }

            const innerW = p.w - 4;
            const innerH = p.h - 4;
            const innerX = p.x + 2;
            const innerY = p.y + 2;

            if (innerW >= 4 && innerH >= 4 && (activeCompPool.length > 0 || allowEmpty)) {
                let chosenComp = null;
                if (allowEmpty && activeCompPool.length === 0) {
                    chosenComp = 'empty';
                } else if (activeCompPool.length > 0) {
                    const poolIdx = pIdx % (activeCompPool.length + (allowEmpty ? 1 : 0));
                    chosenComp = (allowEmpty && poolIdx === activeCompPool.length) ? 'empty' : activeCompPool[poolIdx % activeCompPool.length];
                }

                if (chosenComp === 'screenCRT' && innerW >= 6 && innerH >= 6) {
                    this.renderScreenFrame(data, size, padding, innerX, innerY, innerW, innerH, panelRamp, pal, applyBright, (sx_pos, sy_pos) => {
                        const isScanline = sy_pos % 2 === 0;
                        const lineY = innerY + 2 + ((frameIdx * 3) % (innerH - 4));
                        const isTerminalLine = (sy_pos === lineY || sy_pos === lineY + 1);

                        let scrColor = pal.ramps.green[0];
                        if (isTerminalLine && !isScanline) scrColor = pal.ramps.green[pal.ramps.green.length - 1];
                        return scrColor;
                    });
                }
                else if (chosenComp === 'screenNoise' && innerW >= 6 && innerH >= 6) {
                    this.renderScreenFrame(data, size, padding, innerX, innerY, innerW, innerH, panelRamp, pal, applyBright, (sx_pos, sy_pos) => {
                        const grayRamp = pal.ramps.gray;
                        const rand = Math.sin(sx_pos * 12.9898 + sy_pos * 78.233 + (frameIdx + 1) * 43758.5453);
                        const noiseVal = (rand - Math.floor(rand));
                        if (noiseVal < 0.4) return grayRamp[0];
                        if (noiseVal < 0.8) return grayRamp[Math.floor(grayRamp.length / 2)];
                        return grayRamp[grayRamp.length - 1];
                    });
                }
                else if (chosenComp === 'screenOsc' && innerW >= 6 && innerH >= 6) {
                    const midScreenY = innerY + Math.floor(innerH / 2);
                    const oscRamp = pal.ramps.yellow;
                    this.renderScreenFrame(data, size, padding, innerX, innerY, innerW, innerH, panelRamp, pal, applyBright, (sx_pos, sy_pos) => {
                        const phase = (frameIdx * Math.PI / 2) + (sx_pos * 0.5);
                        const waveY = midScreenY + Math.round(Math.sin(phase) * (innerH * 0.25));
                        if (sy_pos === waveY) return oscRamp[oscRamp.length - 1];
                        return [10, 20, 15];
                    });
                }
                else if (chosenComp === 'buttons') {
                    const btnRamps = [pal.ramps.red, pal.ramps.yellow, pal.ramps.green];
                    let btnIdx = 0;
                    for (let by = innerY; by < innerY + innerH; by += 3) {
                        for (let bx = innerX; bx < innerX + innerW; bx += 3) {
                            if (bx + 1 < innerX + innerW && by + 1 < innerY + innerH) {
                                const bRamp = btnRamps[btnIdx % btnRamps.length];
                                const isLit = ((btnIdx + frameIdx) % 3 === 0);
                                const bColor = applyBright(isLit ? bRamp[bRamp.length - 1] : bRamp[0]);

                                for (let dy = 0; dy < 2; dy++) {
                                    for (let dx = 0; dx < 2; dx++) {
                                        if (bx + dx < size - padding && by + dy < size - padding) {
                                            const idx = ((by + dy) * size + (bx + dx)) * 4;
                                            setPixel(data, idx, bColor);
                                        }
                                    }
                                }
                                btnIdx++;
                            }
                        }
                    }
                }
                else if (chosenComp === 'vuMeter') {
                    const activeSegments = ((pIdx + frameIdx) % (innerH + 1));
                    for (let gy = 0; gy < innerH; gy++) {
                        const yPos = innerY + innerH - 1 - gy;
                        let barRamp = pal.ramps.green;
                        if (gy > innerH * 0.6) barRamp = pal.ramps.yellow;
                        if (gy > innerH * 0.8) barRamp = pal.ramps.red;

                        const lit = gy < activeSegments;
                        const barColor = lit ? applyBright(barRamp[barRamp.length - 1]) : applyBright(pal.black);

                        for (let gx = innerX; gx < innerX + innerW; gx++) {
                            if (gx < size - padding && yPos < size - padding) {
                                const idx = (yPos * size + gx) * 4;
                                setPixel(data, idx, barColor);
                            }
                        }
                    }
                }
            }
        });
    },

    renderScreenFrame: function(data, size, padding, innerX, innerY, innerW, innerH, panelRamp, pal, applyBright, pixelCallback) {
        const screenMargin = 1;
        const sx = innerX + screenMargin;
        const sy = innerY + screenMargin;
        const sw = innerW - screenMargin * 2;
        const sh = innerH - screenMargin * 2;

        for (let sy_pos = sy; sy_pos < sy + sh; sy_pos++) {
            for (let sx_pos = sx; sx_pos < sx + sw; sx_pos++) {
                if (sx_pos >= size - padding || sy_pos >= size - padding) continue;
                const idx = (sy_pos * size + sx_pos) * 4;

                if (sy_pos === sy || sx_pos === sx) {
                    setPixel(data, idx, applyBright(pal.black));
                } else if (sy_pos === sy + sh - 1 || sx_pos === sx + sw - 1) {
                    setPixel(data, idx, applyBright(panelRamp[2]));
                } else {
                    const colorRgb = pixelCallback(sx_pos, sy_pos);
                    setPixel(data, idx, applyBright(colorRgb));
                }
            }
        }
    },

    generateBallObject: function(data, size, currentMode, pal, cfg, applyBright) {
        const style = cfg.ballPreset || 'basic';
        const diameterPct = (cfg.ballDiameter || 80) / 100;
        const radius = (size / 2) * diameterPct;
        const center = size / 2;
        
        const rampKey = cfg.ballRampColor || 'blue';
        const activeRamp = pal.ramps[rampKey] || pal.ramps.blue;

        const lxOffset = ((cfg.lightX || -30) / 100) * radius;
        const lyOffset = ((cfg.lightY || -30) / 100) * radius;
        const lightCenterX = center + lxOffset;
        const lightCenterY = center + lyOffset;

        const swirlStrands = cfg.swirlStrands || 12;
        const swirlAccentKey = cfg.swirlAccentRamp || 'yellow';
        const swirlAccentRamp = pal.ramps[swirlAccentKey] || pal.ramps.yellow;
        const swirlAccentDensity = cfg.swirlAccentDensity || 4;

        for (let y = 0; y < size; y++) {
            for (let x = 0; x < size; x++) {
                const idx = (y * size + x) * 4;
                const dx = x - center;
                const dy = y - center;
                const distFromCenter = Math.sqrt(dx * dx + dy * dy);

                if (distFromCenter > radius) {
                    data[idx + 3] = 0;
                    continue;
                }

                if (distFromCenter >= radius - 1) {
                    setPixel(data, idx, applyBright(pal.black));
                    continue;
                }

                if (style === 'basic') {
                    const ldx = x - lightCenterX;
                    const ldy = y - lightCenterY;
                    const distFromLight = Math.sqrt(ldx * ldx + ldy * ldy);
                    const maxLightDist = radius * 2.2;
                    
                    let intensity = 1.0 - Math.min(1.0, distFromLight / maxLightDist);
                    intensity = Math.pow(intensity, 1.4);

                    setPixel(data, idx, applyBright(sampleRamp(activeRamp, intensity, currentMode)));
                } 
                else if (style === 'swirl') {
                    const normDist = distFromCenter / radius;
                    const baseShade = Math.max(0, Math.min(1, 1.0 - normDist * 0.5));

                    const angle = Math.atan2(dy, dx);
                    const strandPattern = Math.sin(angle * swirlStrands + Math.sin(distFromCenter * 0.3) * 3);
                    
                    let chosenRamp = activeRamp;
                    let shadeFactor = baseShade;

                    if (Math.random() * 100 < swirlAccentDensity) {
                        chosenRamp = swirlAccentRamp;
                        shadeFactor = 0.8;
                    } else if (strandPattern > 0.3) {
                        shadeFactor = Math.min(1.0, baseShade * 1.3);
                    } else if (strandPattern < -0.3) {
                        shadeFactor = baseShade * 0.5;
                    }

                    setPixel(data, idx, applyBright(sampleRamp(chosenRamp, shadeFactor, currentMode)));
                }
                else if (style === 'yarn') {
                    setPixel(data, idx, applyBright(pal.black));
                }
            }
        }

        if (style === 'yarn') {
            let selectedColors = cfg.yarnColors;
            if (typeof selectedColors === 'string') {
                selectedColors = selectedColors.split(',');
            }
            if (!Array.isArray(selectedColors) || selectedColors.length === 0) {
                selectedColors = ['blue'];
            }

            const colorPool = [];
            selectedColors.forEach(cKey => {
                const key = String(cKey).trim().toLowerCase();
                if (key === 'black') {
                    colorPool.push([pal.black]);
                } else if (key === 'grey' || key === 'gray') {
                    if (pal.ramps.gray) colorPool.push(pal.ramps.gray);
                } else if (pal.ramps[key]) {
                    colorPool.push(pal.ramps[key]);
                }
            });

            if (colorPool.length === 0) {
                colorPool.push(pal.ramps.blue || [pal.black]);
            }

            const yarnType = cfg.yarnWindingType || 'typeA';
            const density = cfg.yarnDensity || 80;
            const thickness = cfg.yarnThickness || 2;

            const drawYarnPixel = (px, py, colorRgb) => {
                const x = Math.floor(px);
                const y = Math.floor(py);
                if (x < 0 || x >= size || y < 0 || y >= size) return;
                
                const dx = x - center;
                const dy = y - center;
                const dist = Math.sqrt(dx * dx + dy * dy);

                if (dist < radius - 1) {
                    const idx = (y * size + x) * 4;
                    setPixel(data, idx, applyBright(colorRgb));
                }
            };

            const drawLineSegment = (x1, y1, x2, y2, colorRgb) => {
                const steps = Math.hypot(x2 - x1, y2 - y1) * 2;
                for (let s = 0; s <= steps; s++) {
                    const t = s / (steps || 1);
                    const cx = x1 + (x2 - x1) * t;
                    const cy = y1 + (y2 - y1) * t;

                    for (let tx = -Math.floor(thickness/2); tx <= Math.floor(thickness/2); tx++) {
                        for (let ty = -Math.floor(thickness/2); ty <= Math.floor(thickness/2); ty++) {
                            drawYarnPixel(cx + tx, cy + ty, colorRgb);
                        }
                    }
                }
            };

            function getThreadColor() {
                const chosenRamp = colorPool[Math.floor(Math.random() * colorPool.length)];
                return chosenRamp[Math.floor(Math.random() * chosenRamp.length)];
            }

            if (yarnType === 'typeA') {
                for (let i = 0; i < density; i++) {
                    const angle = (i / density) * Math.PI + (Math.random() - 0.5) * 0.15;
                    const chordLen = (radius * 0.85) + (Math.random() * radius * 0.25);

                    const x1 = center + Math.cos(angle) * chordLen;
                    const y1 = center + Math.sin(angle) * chordLen;
                    const x2 = center - Math.cos(angle) * chordLen;
                    const y2 = center - Math.sin(angle) * chordLen;

                    drawLineSegment(x1, y1, x2, y2, getThreadColor());
                }
            } 
            else if (yarnType === 'typeB') {
                for (let i = 0; i < density; i++) {
                    const a1 = Math.random() * Math.PI * 2;
                    const a2 = Math.random() * Math.PI * 2;
                    
                    const r1 = radius * (0.6 + Math.random() * 0.38);
                    const r2 = radius * (0.6 + Math.random() * 0.38);

                    const x1 = center + Math.cos(a1) * r1;
                    const y1 = center + Math.sin(a1) * r1;
                    const x2 = center + Math.cos(a2) * r2;
                    const y2 = center + Math.sin(a2) * r2;

                    drawLineSegment(x1, y1, x2, y2, getThreadColor());
                }
            }
        }
    },

    generateGrass: function(data, size, currentMode, pal, cfg, applyBright) {
        const themeKey = cfg.grassTheme || 'classic';
        const activeGrassSet = pal.grassThemes[themeKey] || pal.grassThemes.classic;

        const detail = cfg.grassDetail || 30;
        const flower = cfg.flowerDensity !== undefined ? cfg.flowerDensity : 5;
        const stone = cfg.stoneDensity !== undefined ? cfg.stoneDensity : 5;
        const overlayMode = cfg.grassOverlayType || 'fence';
        const maxColors = cfg.colorCount || 8;

        let cobbleMap = null;
        const gridCount = 4;
        const cellSize = size / gridCount;

        if (overlayMode === 'cobble') {
            const overlaySpacing = cfg.grassOverlaySpacing || 2;
            const checkedBoxes = cfg.cobbleColors || ['gray', 'blue', 'red'];

            if (overlaySpacing > 0 && checkedBoxes.length > 0) {
                cobbleMap = Array(gridCount).fill().map(() => Array(gridCount).fill(null));
                for(let gY=0; gY<gridCount; gY++) {
                    for(let gX=0; gX<gridCount; gX++) {
                        if (cobbleMap[gY][gX] !== null) continue;
                        let w = 1, h = 1;
                        if (gX + 1 < gridCount && cobbleMap[gY][gX+1] === null && Math.random() > 0.5) w = 2;
                        if (w === 1 && gY + 1 < gridCount && cobbleMap[gY+1][gX] === null && Math.random() > 0.5) h = 2;

                        let chosenKey = checkedBoxes[Math.floor(Math.random() * checkedBoxes.length)];
                        let activeRamp = pal.ramps[chosenKey] || pal.ramps.gray;

                        for(let dy=0; dy<h; dy++) {
                            for(let dx=0; dx<w; dx++) {
                                cobbleMap[gY+dy][gX+dx] = { startX: gX*cellSize, startY: gY*cellSize, endX: (gX+w)*cellSize, endY: (gY+h)*cellSize, activeRamp, overlaySpacing };
                            }
                        }
                    }
                }
            }
        }

        const fenceAlgo = cfg.fenceWoodAlgorithm || 'typeA';
        const fenceGrain = cfg.fenceGrainDensity || 6;
        const fenceBrightMult = (cfg.fenceBrightness || 100) / 100;
        const numPickets = 4;
        const picketWidth = size / numPickets;
        const picketGap = Math.max(2, Math.floor(picketWidth * 0.3));
        
        const topMargin = Math.floor(size * 0.12);
        const archHeight = Math.floor(picketWidth * 0.3);
        const beamHeight = Math.max(3, Math.floor(size * 0.08)); 

        const bottomBeamY2 = size - 4;
        const bottomBeamY1 = bottomBeamY2 - beamHeight;
        const topBeamY1 = topMargin + archHeight + 2;
        const topBeamY2 = topBeamY1 + beamHeight;

        const fenceSeeds = [];
        if (overlayMode === 'fence' && fenceAlgo === 'typeB') {
            for (let p = 0; p < numPickets; p++) {
                fenceSeeds.push({
                    centerPrimary: (Math.random() * 0.6 + 0.2) * size,
                    ringScalePrimary: 0.02 + Math.random() * 0.03,
                    ringScalePerp: 0.15 + Math.random() * 0.25,
                    hasKnot: Math.random() < 0.4,
                    knotPrimary: (Math.random() * 0.6 + 0.2) * size,
                    knotPerp: (p + 0.5) * picketWidth,
                    knotRadius: 2.0 + Math.random() * 2.5
                });
            }
        }

        for (let y = 0; y < size; y++) {
            for (let x = 0; x < size; x++) {
                const idx = (y * size + x) * 4;
                let drawnOverlay = false;

                if (overlayMode === 'cobble' && cobbleMap) {
                    const cell = cobbleMap[Math.floor(y / cellSize)][Math.floor(x / cellSize)];
                    const overlaySpacing = cell.overlaySpacing;

                    const stoneX1 = Math.floor(cell.startX + overlaySpacing);
                    const stoneY1 = Math.floor(cell.startY + overlaySpacing);
                    const stoneX2 = Math.floor(cell.endX - overlaySpacing);
                    const stoneY2 = Math.floor(cell.endY - overlaySpacing);

                    const isBorder = (x === stoneX1 && y >= stoneY1 && y <= stoneY2) ||
                                     (y === stoneY1 && x >= stoneX1 && x <= stoneX2) ||
                                     (x === stoneX2 && y >= stoneY1 && y <= stoneY2) ||
                                     (y === stoneY2 && x >= stoneX1 && x <= stoneX2);

                    const isInsideStone = (x > stoneX1 && x < stoneX2 && y > stoneY1 && y < stoneY2);

                    if (isBorder) {
                        setPixel(data, idx, applyBright(pal.black));
                        drawnOverlay = true;
                    } else if (isInsideStone) {
                        const normX = (x - stoneX1) / (stoneX2 - stoneX1);
                        const normY = (y - stoneY1) / (stoneY2 - stoneY1);
                        const jitter = currentMode === 'highcolor' ? 0.03 : 0.15;
                        let gradientValue = Math.max(0, Math.min(1, 1.0 - ((normX + normY) / 2) + (Math.random() - 0.5) * jitter));

                        let ramp = cell.activeRamp;
                        let finalColor = applyBright(sampleRamp(ramp, gradientValue, currentMode));

                        if (currentMode === 'dynamic') {
                            const step = 255 / (maxColors - 1);
                            finalColor = [Math.round(finalColor[0]/step)*step, Math.round(finalColor[1]/step)*step, Math.round(finalColor[2]/step)*step];
                        }
                        setPixel(data, idx, finalColor);
                        drawnOverlay = true;
                    }
                }

                else if (overlayMode === 'fence') {
                    const localX = x % Math.floor(picketWidth);
                    const picketId = Math.floor(x / picketWidth);

                    const pLeft = Math.floor(picketGap / 2);
                    const pRight = Math.floor(picketWidth - picketGap / 2) - 1;
                    const pWidthActual = pRight - pLeft + 1;

                    let isPicketBody = false;
                    let isPicketBorder = false;

                    if (localX >= pLeft && localX <= pRight && y >= topMargin) {
                        const relX = localX - pLeft;
                        const distFromCenter = Math.abs((relX - (pWidthActual - 1) / 2) / ((pWidthActual - 1) / 2));
                        const capY = topMargin + Math.floor(distFromCenter * distFromCenter * archHeight);

                        if (y >= capY) {
                            isPicketBody = true;
                            if (y === capY || localX === pLeft) {
                                isPicketBorder = true;
                            }
                        }
                    }

                    const isCrossBeam = (y >= bottomBeamY1 && y <= bottomBeamY2) || (y >= topBeamY1 && y <= topBeamY2);
                    const isBeamBorder = (y === bottomBeamY1 || y === bottomBeamY2 || y === topBeamY1 || y === topBeamY2);

                    if (isPicketBody) {
                        if (isPicketBorder) {
                            setPixel(data, idx, applyBright(pal.black, fenceBrightMult));
                        } else {
                            if (fenceAlgo === 'typeA') {
                                const distortion = Math.sin(y * 0.08 + picketId * 3) * 5;
                                const grainPattern = Math.sin((x + distortion) * (fenceGrain * 0.15));
                                const normalized = (grainPattern + 1) / 2;

                                const minShadeIndex = 1;
                                const colorIdx = minShadeIndex + Math.floor(normalized * (pal.woodBody.length - minShadeIndex - 0.01));
                                setPixel(data, idx, applyBright(pal.woodBody[colorIdx], fenceBrightMult));
                            } else {
                                const seed = fenceSeeds[picketId];
                                let evalY = y;
                                let evalX = x;

                                if (seed.hasKnot) {
                                    const kdx = y - seed.knotPrimary;
                                    const kdy = x - seed.knotPerp;
                                    const kdist = Math.sqrt(kdx * kdx + kdy * kdy);

                                    if (kdist <= seed.knotRadius) {
                                        const coreShade = (kdist < seed.knotRadius * 0.5) ? pal.black : pal.woodBody[0];
                                        setPixel(data, idx, applyBright(coreShade, fenceBrightMult));
                                        drawnOverlay = true;
                                        continue;
                                    }

                                    const deflectForce = Math.exp(-kdist * 0.12) * (fenceGrain * 1.5);
                                    evalY += (kdy / (kdist + 0.001)) * deflectForce;
                                    evalX += (kdx / (kdist + 0.001)) * deflectForce * 0.5;
                                }

                                const dY = (evalY - seed.centerPrimary) * seed.ringScalePrimary;
                                const dX = (evalX - (picketId * picketWidth)) * seed.ringScalePerp;
                                
                                const ringDist = Math.sqrt(dY * dY + dX * dX * 12.0);
                                const wave = Math.sin(ringDist * fenceGrain * 2.2 + Math.sin(evalY * 0.05) * 1.5);
                                const normWave = (wave + 1.0) / 2.0;

                                setPixel(data, idx, applyBright(sampleRamp(pal.woodBody, normWave, currentMode), fenceBrightMult));
                            }
                        }
                        drawnOverlay = true;
                    } 
                    else if (isCrossBeam) {
                        if (isBeamBorder) {
                            setPixel(data, idx, applyBright(pal.black, fenceBrightMult));
                        } else {
                            const grainPattern = Math.sin((y * 0.4) * (fenceGrain * 0.15));
                            const normalized = (grainPattern + 1) / 2;

                            const minShadeIndex = 1;
                            const colorIdx = minShadeIndex + Math.floor(normalized * (pal.woodBody.length - minShadeIndex - 0.01));
                            
                            let finalColor = applyBright(pal.woodBody[colorIdx], fenceBrightMult * 0.85);
                            setPixel(data, idx, finalColor);
                        }
                        drawnOverlay = true;
                    }
                }

                if (!drawnOverlay) {
                    const rand = Math.random() * 100;
                    let grassColor = [0,0,0];

                    if (flower > 0 && rand < flower) {
                        grassColor = Math.random() > 0.5 ? pal.pink : pal.yellow;
                    } else if (stone > 0 && rand < (flower + stone)) {
                        grassColor = findNearestInRamp([120,120,120], pal.ramps.gray);
                    } else if (rand < (flower + stone + detail)) {
                        grassColor = activeGrassSet[0];
                    } else {
                        grassColor = activeGrassSet[Math.floor(Math.random() * (activeGrassSet.length - 1)) + 1];
                    }

                    setPixel(data, idx, applyBright(grassColor));
                }
            }
        }
    },

    generateCobblestone: function(data, size, currentMode, pal, cfg, applyBright) {
        const maxColors = cfg.colorCount || 8;
        const checkedBoxes = cfg.stoneColors || ['blue', 'yellow', 'brown'];
        const activeColorKeys = checkedBoxes.length > 0 ? checkedBoxes : ['gray'];

        const gridCount = 4;
        const cellSize = size / gridCount;
        let map = Array(gridCount).fill().map(() => Array(gridCount).fill(null));
        
        for(let gY=0; gY<gridCount; gY++) {
            for(let gX=0; gX<gridCount; gX++) {
                if (map[gY][gX] !== null) continue;
                let w = 1, h = 1;
                if (gX + 1 < gridCount && map[gY][gX+1] === null && Math.random() > 0.5) w = 2;
                if (w === 1 && gY + 1 < gridCount && map[gY+1][gX] === null && Math.random() > 0.5) h = 2;

                let chosenKey = activeColorKeys[Math.floor(Math.random() * activeColorKeys.length)];
                let activeRamp = pal.ramps[chosenKey] || pal.ramps.gray;

                for(let dy=0; dy<h; dy++) {
                    for(let dx=0; dx<w; dx++) {
                        map[gY+dy][gX+dx] = { startX: gX*cellSize, startY: gY*cellSize, endX: (gX+w)*cellSize, endY: (gY+h)*cellSize, activeRamp };
                    }
                }
            }
        }

        for (let y = 0; y < size; y++) {
            for (let x = 0; x < size; x++) {
                const idx = (y * size + x) * 4;
                const cell = map[Math.floor(y / cellSize)][Math.floor(x / cellSize)];

                if (x === cell.startX || y === cell.startY) {
                    setPixel(data, idx, pal.black);
                } else {
                    const normX = (x - cell.startX) / (cell.endX - cell.startX);
                    const normY = (y - cell.startY) / (cell.endY - cell.startY);
                    const jitter = currentMode === 'highcolor' ? 0.03 : 0.15;
                    let gradientValue = Math.max(0, Math.min(1, 1.0 - ((normX + normY) / 2) + (Math.random() - 0.5) * jitter));

                    let ramp = cell.activeRamp;
                    let finalColor = applyBright(sampleRamp(ramp, gradientValue, currentMode));

                    if (currentMode === 'dynamic') {
                        const step = 255 / (maxColors - 1);
                        finalColor = [Math.round(finalColor[0]/step)*step, Math.round(finalColor[1]/step)*step, Math.round(finalColor[2]/step)*step];
                    }

                    setPixel(data, idx, finalColor);
                }
            }
        }
    },

    generateCarpet: function(data, size, currentMode, pal, cfg, applyBright) {
        const colorSelect = cfg.carpetColor || 'gray';
        const roughness = cfg.carpetRoughness || 4;
        const maxColors = cfg.colorCount || 8;

        let chosenKey = colorSelect === 'random' ? Object.keys(pal.ramps)[Math.floor(Math.random() * 5)] : colorSelect;
        if (!pal.ramps[chosenKey]) chosenKey = 'gray';
        let activeRamp = pal.ramps[chosenKey];

        const half = size / 2;

        for (let y = 0; y < size; y++) {
            for (let x = 0; x < size; x++) {
                const idx = (y * size + x) * 4;
                const isLeftColumn = x < half;
                const isTopRow = y < half;
                const isVertical = (isLeftColumn && isTopRow) || (!isLeftColumn && !isTopRow);

                let patternFactor = 0.5;
                if (isVertical) patternFactor = 0.4 + Math.sin(x * 1.8) * 0.3;
                else patternFactor = 0.4 + Math.sin(y * 1.8) * 0.3;

                const noiseMult = currentMode === 'highcolor' ? 0.05 : 0.12;
                const noise = (Math.random() - 0.5) * (roughness * noiseMult);
                let finalFactor = Math.max(0, Math.min(1, patternFactor + noise));

                let finalColor;
                if (currentMode === 'highcolor') {
                    finalColor = applyBright(sampleRamp(activeRamp.slice(1), finalFactor, currentMode));
                } else {
                    const minShadeIdx = 1;
                    let shadeIdx = minShadeIdx + Math.floor(finalFactor * (activeRamp.length - minShadeIdx - 0.01));
                    finalColor = applyBright(activeRamp[shadeIdx]);
                }

                if (currentMode === 'dynamic') {
                    const step = 255 / (maxColors - 1);
                    finalColor = [Math.round(finalColor[0]/step)*step, Math.round(finalColor[1]/step)*step, Math.round(finalColor[2]/step)*step];
                }

                setPixel(data, idx, finalColor);
            }
        }
    },

    generateDungeonBricks: function(data, size, currentMode, pal, cfg, applyBright) {
        const brickType = cfg.dungeonType || 'dungeon';
        const activeColorKeys = cfg.brickColors && cfg.brickColors.length > 0 ? cfg.brickColors : ['red'];
        const maxColors = cfg.colorCount || 8;

        if (brickType === 'redbrick') {
            const numRows = 8;
            const rowHeight = size / numRows;
            const brickWidth = size / 4;
            const mortarWidth = Math.max(1, Math.floor(size / 32));

            const lightMortarColor = [43, 43, 43];

            const brickGrid = [];
            for (let r = 0; r < numRows; r++) {
                brickGrid[r] = [];
                for (let c = 0; c < 8; c++) {
                    const chosenKey = activeColorKeys[Math.floor(Math.random() * activeColorKeys.length)];
                    brickGrid[r][c] = pal.ramps[chosenKey] || pal.ramps.red;
                }
            }

            for (let y = 0; y < size; y++) {
                const rowIdx = Math.floor(y / rowHeight);
                const relY = y % Math.floor(rowHeight);

                const isHorizMortar = (relY < mortarWidth);
                const shiftX = (rowIdx % 2) * (brickWidth / 2);

                for (let x = 0; x < size; x++) {
                    const idx = (y * size + x) * 4;
                    const shiftedX = (x + shiftX) % size;
                    const colIdx = Math.floor(shiftedX / brickWidth);
                    const relX = shiftedX % Math.floor(brickWidth);

                    const isVertMortar = (relX < mortarWidth);

                    if (isHorizMortar || isVertMortar) {
                        setPixel(data, idx, applyBright(lightMortarColor));
                    } else {
                        const activeRamp = brickGrid[rowIdx][colIdx];
                        const normX = relX / brickWidth;
                        const normY = relY / rowHeight;

                        let factor = 0.35 + (1.0 - (normX + normY) * 0.35) * 0.5 + (Math.sin(x * 0.4 + y * 0.2) * 0.08);
                        factor = Math.max(0, Math.min(1, factor));

                        let finalColor = applyBright(sampleRamp(activeRamp, factor, currentMode));

                        if (currentMode === 'dynamic') {
                            const step = 255 / (maxColors - 1);
                            finalColor = [Math.round(finalColor[0]/step)*step, Math.round(finalColor[1]/step)*step, Math.round(finalColor[2]/step)*step];
                        }

                        setPixel(data, idx, finalColor);
                    }
                }
            }
        } 
        else {
            const rows = 4;
            const rowHeight = size / rows;
            const brickWidth = size / 2;

            const brickGrid = [];
            for (let r = 0; r < rows; r++) {
                brickGrid[r] = [];
                for (let c = 0; c < 4; c++) {
                    const chosenKey = activeColorKeys[Math.floor(Math.random() * activeColorKeys.length)];
                    brickGrid[r][c] = pal.ramps[chosenKey] || pal.ramps.red;
                }
            }

            for (let y = 0; y < size; y++) {
                const rY = Math.floor(y / rowHeight);
                const xOffset = (rY % 2) * (brickWidth / 2);

                for (let x = 0; x < size; x++) {
                    const idx = (y * size + x) * 4;
                    const shiftedX = (x + xOffset) % size;
                    const cX = Math.floor(shiftedX / brickWidth);

                    if (y % Math.floor(rowHeight) === 0 || shiftedX === 0) {
                        setPixel(data, idx, pal.black);
                    } else {
                        const activeRamp = brickGrid[rY][cX];
                        let factor = currentMode === 'highcolor'
                            ? 0.5 + (Math.sin(x * 0.1) * 0.15) + (Math.random() - 0.5) * 0.15
                            : 0.2 + (Math.random() * 0.7) + (Math.sin(x * 0.1) * 0.1); 
                        factor = Math.max(0, Math.min(1, factor));

                        let finalColor = applyBright(sampleRamp(activeRamp, factor, currentMode));

                        if (currentMode === 'dynamic') {
                            const step = 255 / (maxColors - 1);
                            finalColor = [Math.round(finalColor[0]/step)*step, Math.round(finalColor[1]/step)*step, Math.round(finalColor[2]/step)*step];
                        }

                        setPixel(data, idx, finalColor);
                    }
                }
            }
        }
    },

    generateMetalPlating: function(data, size, currentMode, pal, cfg, applyBright) {
        const activeColorKeys = cfg.metalColors && cfg.metalColors.length > 0 ? cfg.metalColors : ['gray'];
        const maxColors = cfg.colorCount || 8;
        const panelLayout = cfg.metalPanelLayout || 'quad';
        const hasHole = cfg.metalHasHole === true;

        const isSingle = (panelLayout === 'single');
        const hSize = Math.floor(size / (isSingle ? 1 : 2));

        const plateRamps = [];
        const numPanels = isSingle ? 1 : 4;
        for (let p = 0; p < numPanels; p++) {
            const chosenKey = activeColorKeys[Math.floor(Math.random() * activeColorKeys.length)];
            plateRamps[p] = pal.ramps[chosenKey] || pal.ramps.gray;
        }

        const center = size / 2;
        const holeRadius = 16;
        const yellowRamp = pal.ramps.yellow || [[172, 124, 0], [248, 184, 0], [252, 224, 168]];
        const yellowRimColor = yellowRamp[yellowRamp.length - 1];

        for (let y = 0; y < size; y++) {
            for (let x = 0; x < size; x++) {
                const idx = (y * size + x) * 4;

                if (hasHole) {
                    const dx = x - center;
                    const dy = y - center;
                    const distFromCenter = Math.hypot(dx, dy);

                    if (distFromCenter >= holeRadius - 1 && distFromCenter <= holeRadius) {
                        setPixel(data, idx, applyBright(pal.black));
                        continue;
                    }
                    if (distFromCenter >= holeRadius - 2 && distFromCenter < holeRadius - 1) {
                        setPixel(data, idx, applyBright(yellowRimColor));
                        continue;
                    }
                    if (distFromCenter < holeRadius - 2) {
                        setPixel(data, idx, applyBright(pal.black));
                        continue;
                    }
                }

                let plateIdx = 0;
                if (!isSingle) {
                    plateIdx = (y < hSize ? 0 : 2) + (x < hSize ? 0 : 1);
                }
                const activeRamp = plateRamps[plateIdx];

                const rx = x % hSize;
                const ry = y % hSize;

                const isOuterBorder = (x === 0 || y === 0 || (!isSingle && (x === hSize || y === hSize)));
                const isRivet = (rx === 4 || rx === hSize - 4) && (ry === 4 || ry === hSize - 4);

                if (isOuterBorder || isRivet) {
                    setPixel(data, idx, pal.black);
                } else {
                    const normX = rx / hSize;
                    const normY = ry / hSize;
                    const jitter = currentMode === 'highcolor' ? 0.02 : 0.1;
                    let factor = Math.max(0, Math.min(1, 1.0 - ((normX + normY) / 2) + (Math.random() - 0.5) * jitter));

                    let finalColor = applyBright(sampleRamp(activeRamp, factor, currentMode));

                    if (currentMode === 'dynamic') {
                        const step = 255 / (maxColors - 1);
                        finalColor = [Math.round(finalColor[0]/step)*step, Math.round(finalColor[1]/step)*step, Math.round(finalColor[2]/step)*step];
                    }

                    setPixel(data, idx, finalColor);
                }
            }
        }
    },

    generateWood: function(data, size, pal, cfg, applyBright, currentMode = cfg.currentMode || 'bit9') {
        const algo = cfg.woodAlgorithm || 'typeB';
        const orientation = cfg.woodOrientation || 'horizontal';
        const density = cfg.grainDensity || 6;
        const knotChance = cfg.knotDensity || 3;
        const rampKey = cfg.woodRamp || 'brown';
        
        const woodSet = pal.ramps[rampKey] || pal.woodBody;

        if (algo === 'typeA') {
            const plankDim = size / 4;
            const knotProb = knotChance * 0.002;

            for (let y = 0; y < size; y++) {
                for (let x = 0; x < size; x++) {
                    const idx = (y * size + x) * 4;

                    const mainAxis = (orientation === 'vertical') ? x : y;
                    const perpAxis = (orientation === 'vertical') ? y : x;

                    const plankId = Math.floor(mainAxis / plankDim);

                    if (mainAxis % Math.floor(plankDim) === 0) { setPixel(data, idx, pal.black); continue; }
                    if (Math.random() < knotProb && mainAxis % plankDim > 4 && mainAxis % plankDim < plankDim - 4) {
                        setPixel(data, idx, pal.black); if(idx + 4 < data.length) setPixel(data, idx + 4, pal.black); continue;
                    }

                    const grainPattern = Math.sin((mainAxis + Math.sin(perpAxis * 0.08 + plankId * 3) * 5) * (density * 0.15));
                    const normalized = (grainPattern + 1) / 2;

                    let finalColor;
                    if (currentMode === 'highcolor') {
                        finalColor = applyBright(sampleRamp(woodSet.slice(1), normalized, currentMode));
                    } else {
                        const minShadeIndex = 1; 
                        const colorIdx = minShadeIndex + Math.floor(normalized * (woodSet.length - minShadeIndex - 0.01));
                        finalColor = applyBright(woodSet[colorIdx]);
                    }
                    setPixel(data, idx, finalColor);
                }
            }
        }
        
        else if (algo === 'typeB') {
            const numPlanks = 4;
            const plankDim = size / numPlanks;

            const plankSeeds = [];
            for (let p = 0; p < numPlanks; p++) {
                const hasKnot = (Math.random() * 10) < knotChance;
                
                const centerPrimary = (Math.random() * 0.6 + 0.2) * size;
                const knotPrimary = (Math.random() * 0.6 + 0.2) * size;
                const knotPerp = (p + 0.5) * plankDim + (Math.random() - 0.5) * (plankDim * 0.4);

                plankSeeds.push({
                    centerPrimary,
                    ringScalePrimary: 0.02 + Math.random() * 0.03,
                    ringScalePerp: 0.15 + Math.random() * 0.25,
                    hasKnot,
                    knotPrimary,
                    knotPerp,
                    knotRadius: 2.5 + Math.random() * 3.5
                });
            }

            for (let y = 0; y < size; y++) {
                for (let x = 0; x < size; x++) {
                    const idx = (y * size + x) * 4;

                    const primaryCoord = (orientation === 'horizontal') ? x : y;
                    const perpCoord = (orientation === 'horizontal') ? y : x;

                    const plankIdx = Math.floor(perpCoord / plankDim);
                    const localPerp = perpCoord % plankDim;
                    const seed = plankSeeds[plankIdx];

                    const isSeam = (localPerp === 0);
                    const isShadow = (localPerp === 1);
                    const isBevel = (localPerp === Math.floor(plankDim) - 1);

                    if (isSeam) {
                        setPixel(data, idx, applyBright(pal.black));
                        continue;
                    } else if (isShadow) {
                        setPixel(data, idx, applyBright(woodSet[0]));
                        continue;
                    } else if (isBevel) {
                        setPixel(data, idx, applyBright(woodSet[woodSet.length - 1]));
                        continue;
                    }

                    let evalPrimary = primaryCoord;
                    let evalPerp = perpCoord;

                    if (seed.hasKnot) {
                        const kdPrimary = primaryCoord - seed.knotPrimary;
                        const kdPerp = perpCoord - seed.knotPerp;
                        const kdist = Math.sqrt(kdPrimary * kdPrimary + kdPerp * kdPerp);

                        if (kdist <= seed.knotRadius) {
                            const coreShade = (kdist < seed.knotRadius * 0.5) ? pal.black : woodSet[0];
                            setPixel(data, idx, applyBright(coreShade));
                            continue;
                        }

                        const deflectForce = Math.exp(-kdist * 0.12) * (density * 1.5);
                        evalPerp += (kdPerp / (kdist + 0.001)) * deflectForce;
                        evalPrimary += (kdPrimary / (kdist + 0.001)) * deflectForce * 0.5;
                    }

                    const dPrimary = (evalPrimary - seed.centerPrimary) * seed.ringScalePrimary;
                    const dPerp = (evalPerp - (plankIdx * plankDim)) * seed.ringScalePerp;
                    
                    const ringDist = Math.sqrt(dPrimary * dPrimary + dPerp * dPerp * 12.0);
                    const wave = Math.sin(ringDist * density * 2.2 + Math.sin(evalPrimary * 0.05) * 1.5);
                    const normWave = (wave + 1.0) / 2.0;

                    setPixel(data, idx, applyBright(sampleRamp(woodSet, normWave, currentMode)));
                }
            }
        }
        
        else if (algo === 'typeC') {
            const halfSize = size / 2;
            const planksPerTile = 5;
            const stripWidth = halfSize / planksPerTile;

            const slatSeeds = [];
            for (let quad = 0; quad < 4; quad++) {
                slatSeeds[quad] = [];
                for (let p = 0; p < planksPerTile; p++) {
                    const hasKnot = (Math.random() * 10) < (knotChance * 0.4); 
                    slatSeeds[quad][p] = {
                        centerPrimary: (Math.random() * 0.8 + 0.1) * size,
                        ringScalePrimary: 0.015 + Math.random() * 0.025,
                        ringScalePerp: 0.12 + Math.random() * 0.2,
                        brightnessBias: (Math.random() - 0.5) * 0.12,
                        hasKnot,
                        knotPrimary: (Math.random() * 0.8 + 0.1) * size,
                        knotPerp: (p + 0.5) * stripWidth,
                        knotRadius: 1.5 + Math.random() * 2.0
                    };
                }
            }

            for (let y = 0; y < size; y++) {
                for (let x = 0; x < size; x++) {
                    const idx = (y * size + x) * 4;

                    const quadX = x < halfSize ? 0 : 1;
                    const quadY = y < halfSize ? 0 : 1;
                    const quadIdx = quadY * 2 + quadX;

                    const localX = x % halfSize;
                    const localY = y % halfSize;

                    const isVertical = (quadX === quadY);

                    const isQuadBorder = (x === 0 || x === size - 1 || y === 0 || y === size - 1 || x === halfSize || x === halfSize - 1 || y === halfSize || y === halfSize - 1);

                    const primaryCoord = isVertical ? y : x;
                    const perpCoord = isVertical ? localX : localY;

                    const stripIdx = Math.floor(perpCoord / stripWidth);
                    const relPerp = perpCoord % stripWidth;

                    const isStripBorder = (relPerp === 0);

                    if (isQuadBorder || isStripBorder) {
                        setPixel(data, idx, applyBright(pal.black));
                        continue;
                    }

                    const seed = slatSeeds[quadIdx][Math.min(stripIdx, planksPerTile - 1)];

                    let evalPrimary = primaryCoord;
                    let evalPerp = perpCoord;

                    if (seed.hasKnot) {
                        const kdPrimary = primaryCoord - seed.knotPrimary;
                        const kdPerp = perpCoord - seed.knotPerp;
                        const kdist = Math.sqrt(kdPrimary * kdPrimary + kdPerp * kdPerp);

                        if (kdist <= seed.knotRadius) {
                            const coreShade = (kdist < seed.knotRadius * 0.5) ? pal.black : woodSet[0];
                            setPixel(data, idx, applyBright(coreShade));
                            continue;
                        }

                        const deflectForce = Math.exp(-kdist * 0.15) * (density * 1.2);
                        evalPerp += (kdPerp / (kdist + 0.001)) * deflectForce;
                        evalPrimary += (kdPrimary / (kdist + 0.001)) * deflectForce * 0.5;
                    }

                    const dPrimary = (evalPrimary - seed.centerPrimary) * seed.ringScalePrimary;
                    const dPerp = (evalPerp - (stripIdx * stripWidth)) * seed.ringScalePerp;
                    
                    const ringDist = Math.sqrt(dPrimary * dPrimary + dPerp * dPerp * 10.0);
                    const wave = Math.sin(ringDist * density * 2.2 + Math.sin(evalPrimary * 0.05) * 1.5);
                    let normWave = (wave + 1.0) / 2.0;

                    normWave = Math.max(0, Math.min(1, normWave + seed.brightnessBias));

                    setPixel(data, idx, applyBright(sampleRamp(woodSet, normWave, currentMode)));
                }
            }
        }
    },
    generateBathTile: function(data, size, currentMode, pal, cfg, applyBright) {
        const activeColorKeys = cfg.bathTileColors && cfg.bathTileColors.length > 0 ? cfg.bathTileColors : ['blue'];
        const maxColors = cfg.colorCount || 8;
        const gridCount = cfg.bathTileGrid || 12; // Number of mosaic tiles per axis
        
        const tileSize = size / gridCount;
        const groutWidth = 1;
        const groutColor = [220, 225, 230]; // Light pastel-grey grout

        // Pre-calculate color maps for each grid tile
        const tileGrid = [];
        for (let r = 0; r < gridCount; r++) {
            tileGrid[r] = [];
            for (let c = 0; c < gridCount; c++) {
                const chosenKey = activeColorKeys[Math.floor(Math.random() * activeColorKeys.length)];
                const baseRamp = pal.ramps[chosenKey] || pal.ramps.blue;
                tileGrid[r][c] = {
                    ramp: baseRamp,
                    // Pick a shade index and soft variation to achieve pastel tones
                    shadeOffset: Math.random() * 0.4 + 0.3, 
                    lightBias: Math.random() * 0.15 - 0.075
                };
            }
        }

        for (let y = 0; y < size; y++) {
            const rIdx = Math.floor(y / tileSize);
            const relY = y % tileSize;
            const isHorizGrout = relY < groutWidth;

            for (let x = 0; x < size; x++) {
                const idx = (y * size + x) * 4;
                const cIdx = Math.floor(x / tileSize);
                const relX = x % tileSize;
                const isVertGrout = relX < groutWidth;

                if (isHorizGrout || isVertGrout) {
                    setPixel(data, idx, applyBright(groutColor));
                } else {
                    const cell = tileGrid[rIdx][cIdx];
                    const activeRamp = cell.ramp;

                    // Subtle inner-tile specular bevel / soft radial wash
                    const normX = (relX - groutWidth) / (tileSize - groutWidth);
                    const normY = (relY - groutWidth) / (tileSize - groutWidth);
                    const innerGlow = 1.0 - (Math.hypot(normX - 0.3, normY - 0.3) * 0.35);

                    let intensity = Math.max(0, Math.min(1, cell.shadeOffset * innerGlow + cell.lightBias));

                    let baseColor = sampleRamp(activeRamp, intensity, currentMode);

                    // Blend toward pastel tone (mix 35% white into the color)
                    let pastelColor = [
                        Math.round(baseColor[0] + (255 - baseColor[0]) * 0.35),
                        Math.round(baseColor[1] + (255 - baseColor[1]) * 0.35),
                        Math.round(baseColor[2] + (255 - baseColor[2]) * 0.35)
                    ];

                    let finalColor = applyBright(pastelColor);

                    if (currentMode === 'dynamic') {
                        const step = 255 / (maxColors - 1);
                        finalColor = [
                            Math.round(finalColor[0] / step) * step,
                            Math.round(finalColor[1] / step) * step,
                            Math.round(finalColor[2] / step) * step
                        ];
                    }

                    setPixel(data, idx, finalColor);
                }
            }
        }
    },

    generatePortrait: function(data, size, currentMode, pal, cfg, applyBright) {
        const includeAccessories = cfg.portraitAccessories !== false;
        const hasFrame = cfg.portraitHasFrame === true;
        const maxPeople = size <= 32 ? 2 : (size <= 64 ? 3 : 4);
        const requestedCount = cfg.portraitPeopleCount || 'auto';
        const numPeople = (requestedCount === 'auto')
            ? (maxPeople <= 2 ? (1 + Math.floor(Math.random() * maxPeople)) : (2 + Math.floor(Math.random() * (maxPeople - 1))))
            : Math.max(1, Math.min(maxPeople, parseInt(requestedCount, 10) || 2));

        // Build flat palette color list for mapping custom skin tones on strict retro palettes
        const strictPal = (currentMode === 'nes' || currentMode === 'pico8' || currentMode === 'gameboy');
        const flatPalColors = [];
        if (strictPal) {
            flatPalColors.push(pal.black);
            Object.values(pal.ramps).forEach(r => r.forEach(c => flatPalColors.push(c)));
        }
        const mapSkinColor = (rgb) => strictPal ? findNearestInRamp(rgb, flatPalColors) : rgb;

        const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
        const rampKeys = Object.keys(pal.ramps).filter(k => k !== 'grey');

        // 1. Two randomly chosen background gradient colors
        let bgCol1, bgCol2;
        if (currentMode === 'highcolor') {
            const hsvToRgb = (h, s, v) => {
                const f = (n, k = (n + h / 60) % 6) => v - v * s * Math.max(Math.min(k, 4 - k, 1), 0);
                return [Math.round(f(5) * 255), Math.round(f(3) * 255), Math.round(f(1) * 255)];
            };
            const h1 = Math.random() * 360;
            const h2 = (h1 + 60 + Math.random() * 200) % 360;
            bgCol1 = hsvToRgb(h1, 0.45 + Math.random() * 0.35, 0.45 + Math.random() * 0.35);
            bgCol2 = hsvToRgb(h2, 0.45 + Math.random() * 0.35, 0.65 + Math.random() * 0.25);
        } else {
            const k1 = pick(rampKeys);
            const others = rampKeys.filter(k => k !== k1);
            const k2 = pick(others.length ? others : rampKeys);
            const r1 = pal.ramps[k1];
            const r2 = pal.ramps[k2];
            bgCol1 = r1[Math.min(r1.length - 1, 1 + Math.floor(Math.random() * (r1.length - 1)))];
            bgCol2 = r2[Math.min(r2.length - 1, 1 + Math.floor(Math.random() * (r2.length - 1)))];
        }
        const bgMid = [
            Math.round((bgCol1[0] + bgCol2[0]) * 0.5),
            Math.round((bgCol1[1] + bgCol2[1]) * 0.5),
            Math.round((bgCol1[2] + bgCol2[2]) * 0.5)
        ];
        const bgRamp = (currentMode === 'highcolor') ? [bgCol1, bgCol2] : [bgCol1, mapSkinColor(bgMid), bgCol2];

        for (let y = 0; y < size; y++) {
            for (let x = 0; x < size; x++) {
                const idx = (y * size + x) * 4;
                const t = (y / size) * 0.78 + (x / size) * 0.22;
                setPixel(data, idx, applyBright(sampleRamp(bgRamp, t, currentMode)));
            }
        }

        const skinRamps = [
            [[180,128,108], [220,172,148], [244,206,184], [255,230,214]],
            [[175,112,84],  [216,154,120], [242,188,154], [255,216,188]],
            [[148,98,64],   [188,136,94],  [218,168,122], [240,196,154]],
            [[118,70,40],   [156,100,60],  [188,128,82],  [216,160,112]],
            [[78,42,24],    [112,64,38],   [142,88,56],   [170,114,78]],
            [[44,24,16],    [70,40,28],    [96,58,42],    [124,80,60]]
        ];

        const hairKeys = ['darkGray', 'brown', 'rustBrown', 'yellow', 'orange', 'gray', 'brown', 'darkGray', 'blue', 'pink', 'purple', 'teal'];
        const clothKeys = ['blue', 'red', 'green', 'purple', 'orange', 'teal', 'yellow', 'pink', 'gray', 'darkGray'];
        const bodyTypes = ['slim', 'average', 'broad', 'petite'];
        const hairStyles = ['short', 'parted', 'spiky', 'long', 'bob', 'curly', 'bald', 'bun'];
        const clothStyles = ['crew', 'vneck', 'collar', 'jacket'];
        const hatTypes = ['cap', 'beanie', 'tophat', 'fedora'];
        const glassTypes = ['square', 'round', 'sunglasses'];

        const whiteColor = pal.ramps.gray[pal.ramps.gray.length - 1];
        const darkColor = pal.black;
        const slotW = size / numPeople;

        const plot = (px, py, rgb) => {
            const ix = Math.floor(px);
            const iy = Math.floor(py);
            if (ix < 0 || ix >= size || iy < 0 || iy >= size) return;
            setPixel(data, (iy * size + ix) * 4, applyBright(rgb));
        };

        const fillEllipse = (cx, cy, rx, ry, colorOrFn) => {
            const x0 = Math.max(0, Math.floor(cx - rx - 1));
            const x1 = Math.min(size - 1, Math.ceil(cx + rx + 1));
            const y0 = Math.max(0, Math.floor(cy - ry - 1));
            const y1 = Math.min(size - 1, Math.ceil(cy + ry + 1));
            for (let py = y0; py <= y1; py++) {
                for (let px = x0; px <= x1; px++) {
                    const nx = (px - cx) / rx;
                    const ny = (py - cy) / ry;
                    const d2 = nx * nx + ny * ny;
                    if (d2 <= 1.0) {
                        const col = typeof colorOrFn === 'function' ? colorOrFn(px, py, nx, ny, d2) : colorOrFn;
                        if (col) plot(px, py, col);
                    }
                }
            }
        };

        const fillRect = (rx0, ry0, rw, rh, colorOrFn) => {
            const x0 = Math.max(0, Math.floor(rx0));
            const x1 = Math.min(size - 1, Math.floor(rx0 + rw));
            const y0 = Math.max(0, Math.floor(ry0));
            const y1 = Math.min(size - 1, Math.floor(ry0 + rh));
            for (let py = y0; py <= y1; py++) {
                for (let px = x0; px <= x1; px++) {
                    const col = typeof colorOrFn === 'function' ? colorOrFn(px, py) : colorOrFn;
                    if (col) plot(px, py, col);
                }
            }
        };

        for (let p = 0; p < numPeople; p++) {
            const cx = (p + 0.5) * slotW + (Math.random() - 0.5) * (slotW * 0.08);
            const bodyType = pick(bodyTypes);

            let widthScale = 1.0;
            let heightScale = 1.0;
            if (bodyType === 'slim') { widthScale = 0.80; heightScale = 1.03; }
            else if (bodyType === 'broad') { widthScale = 1.18; heightScale = 1.02; }
            else if (bodyType === 'petite') { widthScale = 0.86; heightScale = 0.90; }

            const headRy = Math.max(3.5, Math.min(slotW * 0.33, size * 0.185) * (0.92 + Math.random() * 0.14) * (bodyType === 'petite' ? 0.94 : 1.0));
            const headRx = headRy * (bodyType === 'broad' ? 0.95 : (bodyType === 'slim' ? 0.84 : 0.88));
            const headY = size * (0.50 + (1.0 - heightScale) * 0.25);

            const shoulderW = Math.min(slotW * 0.47, headRx * 1.65 * widthScale);
            const torsoTopY = headY + headRy * 1.16;
            const neckW = Math.max(1.5, headRx * 0.38 * (0.85 + widthScale * 0.15));

            const rawSkinRamp = pick(skinRamps);
            const skinRamp = rawSkinRamp.map(mapSkinColor);

            const hairKey = pick(hairKeys);
            const hairRamp = pal.ramps[hairKey] || pal.ramps.brown;
            const hairStyle = pick(hairStyles);

            const clothKey = pick(clothKeys);
            const clothRamp = pal.ramps[clothKey] || pal.ramps.blue;
            const clothStyle = pick(clothStyles);
            const innerKey = pick(clothKeys.filter(k => k !== clothKey));
            const innerRamp = pal.ramps[innerKey] || pal.ramps.gray;

            const hatType = (includeAccessories && Math.random() < 0.42) ? pick(hatTypes) : 'none';
            const hatRamp = pal.ramps[pick(clothKeys)] || pal.ramps.red;
            const glassType = (includeAccessories && Math.random() < 0.36) ? pick(glassTypes) : 'none';

            // 2a. Back hair (long / bob / curly / bun)
            if (hairStyle === 'long') {
                fillRect(cx - headRx * 1.12, headY - headRy * 0.3, headRx * 2.24, headRy * 2.3, (px, py) => {
                    const t = Math.max(0.1, Math.min(0.85, 0.7 - Math.abs(px - cx) / (headRx * 1.5) * 0.45 - (py - headY) / (headRy * 3.0) * 0.25));
                    return sampleRamp(hairRamp, t, currentMode);
                });
            } else if (hairStyle === 'bob') {
                fillEllipse(cx, headY + headRy * 0.15, headRx * 1.24, headRy * 1.22, (px, py, nx, ny) => {
                    const t = Math.max(0.1, Math.min(0.9, 0.65 - nx * 0.2 - ny * 0.2));
                    return sampleRamp(hairRamp, t, currentMode);
                });
            } else if (hairStyle === 'curly') {
                fillEllipse(cx, headY - headRy * 0.15, headRx * 1.38, headRy * 1.28, (px, py, nx, ny) => {
                    const curl = Math.sin(px * 0.9 + py * 0.9) * 0.15;
                    const t = Math.max(0.05, Math.min(0.95, 0.6 - (nx + ny) * 0.25 + curl));
                    return sampleRamp(hairRamp, t, currentMode);
                });
            } else if (hairStyle === 'bun') {
                fillEllipse(cx, headY - headRy * 1.15, headRx * 0.55, headRy * 0.48, (px, py, nx, ny) => {
                    const t = Math.max(0.1, Math.min(0.95, 0.7 - (nx + ny) * 0.25));
                    return sampleRamp(hairRamp, t, currentMode);
                });
            }

            // 2b. Torso & Clothing
            const torsoH = size - torsoTopY;
            for (let py = Math.max(0, Math.floor(torsoTopY)); py < size; py++) {
                const ty = (py - torsoTopY) / Math.max(1, torsoH);
                // Rounded shoulder curve at top, straighter sides below
                const shoulderCurve = ty < 0.28 ? Math.sqrt(Math.max(0, 1 - Math.pow(1 - ty / 0.28, 2))) : 1.0;
                const halfW = shoulderW * (0.45 + 0.55 * shoulderCurve);
                for (let px = Math.max(0, Math.floor(cx - halfW)); px <= Math.min(size - 1, Math.ceil(cx + halfW)); px++) {
                    const nx = (px - cx) / Math.max(1, halfW);
                    const shade = Math.max(0.1, Math.min(0.95, 0.68 - nx * 0.28 - ty * 0.22));
                    let col = sampleRamp(clothRamp, shade, currentMode);

                    if (clothStyle === 'vneck' && ty < 0.25 && Math.abs(px - cx) < neckW * (1.2 - ty * 3.5)) {
                        col = sampleRamp(skinRamp, 0.55, currentMode);
                    } else if (clothStyle === 'collar' && ty < 0.18 && Math.abs(px - cx) < neckW * 1.45) {
                        col = whiteColor;
                    } else if (clothStyle === 'jacket' && Math.abs(px - cx) < neckW * 1.15) {
                        col = sampleRamp(innerRamp, Math.max(0.15, shade * 0.9), currentMode);
                    }
                    plot(px, py, col);
                }
            }

            // 2c. Neck
            fillRect(cx - neckW, headY + headRy * 0.7, neckW * 2, headRy * 0.65, (px, py) => {
                const nx = (px - cx) / Math.max(1, neckW);
                const t = Math.max(0.1, Math.min(0.85, 0.42 - nx * 0.2 + ((py - headY) / headRy) * 0.1));
                return sampleRamp(skinRamp, t, currentMode);
            });

            // 2d. Ears
            const earRx = Math.max(1, headRx * 0.2);
            const earRy = Math.max(1.2, headRy * 0.26);
            fillEllipse(cx - headRx * 0.96, headY + headRy * 0.05, earRx, earRy, sampleRamp(skinRamp, 0.45, currentMode));
            fillEllipse(cx + headRx * 0.96, headY + headRy * 0.05, earRx, earRy, sampleRamp(skinRamp, 0.35, currentMode));

            // 2e. Head (with smooth 3D lighting)
            fillEllipse(cx, headY, headRx, headRy, (px, py, nx, ny, d2) => {
                if (d2 > 0.88 && size >= 64) return sampleRamp(skinRamp, 0.12, currentMode);
                const light = Math.max(0.1, Math.min(0.98, 0.72 - (nx + 0.35) * 0.25 - (ny + 0.35) * 0.22));
                return sampleRamp(skinRamp, light, currentMode);
            });

            // 2f. Facial Features (Eyes & Mouth)
            const eyeY = headY - headRy * 0.06;
            const eyeOffsetX = Math.max(1.5, headRx * 0.36);
            const eyeR = Math.max(0.7, headRx * 0.14);
            if (size >= 64) {
                fillEllipse(cx - eyeOffsetX, eyeY, eyeR * 1.15, eyeR, whiteColor);
                fillEllipse(cx + eyeOffsetX, eyeY, eyeR * 1.15, eyeR, whiteColor);
                plot(cx - eyeOffsetX, eyeY, darkColor);
                plot(cx + eyeOffsetX, eyeY, darkColor);
            } else {
                plot(cx - eyeOffsetX, eyeY, darkColor);
                plot(cx + eyeOffsetX, eyeY, darkColor);
            }
            const mouthY = headY + headRy * 0.44;
            const mouthW = Math.max(1, Math.floor(headRx * 0.28));
            for (let mx = -mouthW; mx <= mouthW; mx++) {
                plot(cx + mx, mouthY, sampleRamp(skinRamp, 0.15, currentMode));
            }

            // 2g. Front Hair
            if (hairStyle === 'bald') {
                // Subtle specular sheen on forehead
                if (size >= 64) {
                    fillEllipse(cx - headRx * 0.28, headY - headRy * 0.55, headRx * 0.22, headRy * 0.14, sampleRamp(skinRamp, 0.96, currentMode));
                }
            } else if (hairStyle === 'spiky') {
                fillEllipse(cx, headY - headRy * 0.58, headRx * 1.05, headRy * 0.55, (px, py, nx, ny) => {
                    if (ny > 0.3) return null;
                    const spike = Math.sin(nx * 14.0) * 0.25;
                    const t = Math.max(0.1, Math.min(0.95, 0.65 - nx * 0.2 + spike));
                    return sampleRamp(hairRamp, t, currentMode);
                });
                // Spikes at top
                for (let s = -2; s <= 2; s++) {
                    const sx = cx + s * (headRx * 0.34);
                    fillEllipse(sx, headY - headRy * 1.02, headRx * 0.16, headRy * 0.28, sampleRamp(hairRamp, 0.7 - s * 0.08, currentMode));
                }
            } else if (hairStyle === 'parted') {
                fillEllipse(cx, headY - headRy * 0.52, headRx * 1.04, headRy * 0.58, (px, py, nx, ny) => {
                    if (ny > 0.35 + (nx > 0.1 ? -0.15 : 0.1)) return null;
                    return sampleRamp(hairRamp, Math.max(0.15, 0.72 - nx * 0.25), currentMode);
                });
            } else {
                // short, long, bob, curly, bun top crown
                fillEllipse(cx, headY - headRy * 0.54, headRx * 1.04, headRy * 0.54, (px, py, nx, ny) => {
                    if (ny > 0.32) return null;
                    return sampleRamp(hairRamp, Math.max(0.15, 0.7 - nx * 0.25 - ny * 0.15), currentMode);
                });
            }

            // 2h. Glasses
            if (glassType !== 'none') {
                const gRx = Math.max(1.2, headRx * 0.28);
                const gRy = Math.max(1.0, headRy * (glassType === 'round' ? 0.24 : 0.19));
                const frameCol = darkColor;
                const lensCol = (glassType === 'sunglasses')
                    ? sampleRamp(pal.ramps.darkGray || pal.ramps.gray, 0.2, currentMode)
                    : null;

                [-1, 1].forEach(side => {
                    const gx = cx + side * eyeOffsetX;
                    const x0 = Math.floor(gx - gRx);
                    const x1 = Math.ceil(gx + gRx);
                    const y0 = Math.floor(eyeY - gRy);
                    const y1 = Math.ceil(eyeY + gRy);
                    for (let py = y0; py <= y1; py++) {
                        for (let px = x0; px <= x1; px++) {
                            if (glassType === 'round') {
                                const d = Math.hypot((px - gx) / gRx, (py - eyeY) / gRy);
                                if (d <= 1.0 && d >= 0.65) plot(px, py, frameCol);
                                else if (d < 0.65 && lensCol) plot(px, py, lensCol);
                            } else {
                                const isEdge = (px === x0 || px === x1 || py === y0 || py === y1);
                                if (isEdge) plot(px, py, frameCol);
                                else if (lensCol) plot(px, py, lensCol);
                            }
                        }
                    }
                });
                // Bridge
                for (let bx = Math.floor(cx - eyeOffsetX + gRx); bx <= Math.ceil(cx + eyeOffsetX - gRx); bx++) {
                    plot(bx, eyeY, frameCol);
                }
            }

            // 2i. Hats
            if (hatType === 'beanie') {
                fillEllipse(cx, headY - headRy * 0.78, headRx * 1.06, headRy * 0.56, (px, py, nx, ny) => {
                    if (ny > 0.35) return null;
                    return sampleRamp(hatRamp, Math.max(0.15, 0.75 - nx * 0.25), currentMode);
                });
                fillRect(cx - headRx * 1.06, headY - headRy * 0.72, headRx * 2.12, Math.max(1.5, headRy * 0.22), sampleRamp(hatRamp, 0.35, currentMode));
            } else if (hatType === 'cap') {
                fillEllipse(cx, headY - headRy * 0.76, headRx * 1.04, headRy * 0.52, (px, py, nx, ny) => {
                    if (ny > 0.3) return null;
                    return sampleRamp(hatRamp, Math.max(0.15, 0.78 - nx * 0.25), currentMode);
                });
                // Brim
                fillRect(cx - headRx * 0.9, headY - headRy * 0.66, headRx * 2.1, Math.max(1.2, headRy * 0.16), sampleRamp(hatRamp, 0.22, currentMode));
            } else if (hatType === 'tophat') {
                const brimY = headY - headRy * 0.74;
                fillRect(cx - headRx * 0.85, brimY - headRy * 0.85, headRx * 1.7, headRy * 0.85, (px) => {
                    const nx = (px - cx) / Math.max(1, headRx * 0.85);
                    return sampleRamp(hatRamp, Math.max(0.1, 0.65 - nx * 0.35), currentMode);
                });
                fillRect(cx - headRx * 0.85, brimY - Math.max(1, headRy * 0.2), headRx * 1.7, Math.max(1, headRy * 0.18), sampleRamp(pal.ramps.red, 0.7, currentMode));
                fillRect(cx - headRx * 1.25, brimY, headRx * 2.5, Math.max(1.2, headRy * 0.15), sampleRamp(hatRamp, 0.25, currentMode));
            } else if (hatType === 'fedora') {
                const brimY = headY - headRy * 0.72;
                fillRect(cx - headRx * 0.9, brimY - headRy * 0.52, headRx * 1.8, headRy * 0.52, (px) => {
                    const nx = (px - cx) / Math.max(1, headRx * 0.9);
                    return sampleRamp(hatRamp, Math.max(0.15, 0.72 - nx * 0.3), currentMode);
                });
                fillRect(cx - headRx * 1.32, brimY, headRx * 2.64, Math.max(1.2, headRy * 0.16), sampleRamp(hatRamp, 0.3, currentMode));
            }
        }

        // 3. Optional Picture Frame
        if (hasFrame) {
            const fw = Math.max(2, Math.floor(size * 0.06));
            const frameRamp = pal.ramps.brown || pal.ramps.darkGray;
            for (let y = 0; y < size; y++) {
                for (let x = 0; x < size; x++) {
                    if (x < fw || x >= size - fw || y < fw || y >= size - fw) {
                        const isBorder = (x === 0 || x === size - 1 || y === 0 || y === size - 1 || x === fw - 1 || x === size - fw || y === fw - 1 || y === size - fw);
                        const col = isBorder ? pal.black : sampleRamp(frameRamp, 0.6, currentMode);
                        setPixel(data, (y * size + x) * 4, applyBright(col));
                    }
                }
            }
        }
    },

    generatePainting: function(data, size, currentMode, pal, cfg, applyBright) {
        const rawScene = cfg.paintingScene || 'mountain';
        const sceneChoices = ['mountain', 'pines', 'dock', 'desert'];
        const scene = (rawScene === 'random') ? sceneChoices[Math.floor(Math.random() * sceneChoices.length)] : rawScene;
        const rawTime = cfg.paintingTime || 'random';
        const timeChoices = ['morning', 'daylight', 'night'];
        const timeOfDay = (rawTime === 'random') ? timeChoices[Math.floor(Math.random() * timeChoices.length)] : rawTime;
        const hasFrame = cfg.paintingHasFrame !== false;

        const rBlue = pal.ramps.blue || pal.ramps.gray;
        const rPurple = pal.ramps.purple || rBlue;
        const rPink = pal.ramps.pink || pal.ramps.red;
        const rOrange = pal.ramps.orange || pal.ramps.yellow;
        const rYellow = pal.ramps.yellow || pal.ramps.gray;
        const rGreen = pal.ramps.green || pal.ramps.teal;
        const rTeal = pal.ramps.teal || rBlue;
        const rBrown = pal.ramps.brown || pal.ramps.rustBrown;
        const rRust = pal.ramps.rustBrown || rBrown;
        const rDark = pal.ramps.darkGray || pal.ramps.gray;
        const rGray = pal.ramps.gray;
        const whiteCol = rGray[rGray.length - 1];

        const blendColor = (c1, c2, t) => [
            c1[0] + (c2[0] - c1[0]) * t,
            c1[1] + (c2[1] - c1[1]) * t,
            c1[2] + (c2[2] - c1[2]) * t
        ];

        const plot = (px, py, rgb) => {
            const ix = Math.floor(px);
            const iy = Math.floor(py);
            if (ix < 0 || ix >= size || iy < 0 || iy >= size) return;
            setPixel(data, (iy * size + ix) * 4, applyBright(rgb));
        };

        // 1. Sky Gradient Ramp by Time of Day (respecting active palette)
        let skyRamp, orbColor, orbGlowColor;
        if (timeOfDay === 'morning') {
            skyRamp = [rPurple[0], rPink[1], rOrange[2], rYellow[rYellow.length - 1]];
            orbColor = rYellow[rYellow.length - 1];
            orbGlowColor = rOrange[2];
        } else if (timeOfDay === 'night') {
            skyRamp = [pal.black, rDark[0], rBlue[0], rPurple[1]];
            orbColor = whiteCol;
            orbGlowColor = rBlue[2];
        } else {
            skyRamp = [rBlue[0], rBlue[1], rBlue[2], rTeal[rTeal.length - 1]];
            orbColor = rYellow[rYellow.length - 1];
            orbGlowColor = whiteCol;
        }

        const horizonY = (scene === 'dock') ? size * 0.56 : size * 0.72;
        const orbX = size * (0.22 + Math.random() * 0.56);
        const orbY = (timeOfDay === 'morning') ? horizonY - size * (0.08 + Math.random() * 0.1) : size * (0.16 + Math.random() * 0.18);
        const orbR = Math.max(2.5, size * (scene === 'desert' ? 0.11 : 0.08));

        // Draw Sky
        for (let y = 0; y < size; y++) {
            const skyT = Math.max(0, Math.min(1, y / Math.max(1, horizonY)));
            for (let x = 0; x < size; x++) {
                let col = sampleRamp(skyRamp, skyT, currentMode);
                // Sun / Moon + soft radial halo
                const dist = Math.hypot(x - orbX, y - orbY);
                if (dist <= orbR) {
                    col = orbColor;
                } else if (dist <= orbR * 2.6 && y <= horizonY + 2) {
                    const glowT = 1.0 - (dist - orbR) / (orbR * 1.6);
                    if (currentMode === 'highcolor') {
                        col = blendColor(col, orbGlowColor, glowT * 0.45);
                    } else if (glowT > 0.55) {
                        col = sampleRamp([col, orbGlowColor], 0.5, currentMode);
                    }
                }
                setPixel(data, (y * size + x) * 4, applyBright(col));
            }
        }

        // Stars for Starry Night
        if (timeOfDay === 'night') {
            const numStars = Math.max(10, Math.floor(size * 0.45));
            for (let s = 0; s < numStars; s++) {
                const sx = Math.floor(Math.random() * size);
                const sy = Math.floor(Math.random() * (horizonY * 0.85));
                if (Math.hypot(sx - orbX, sy - orbY) > orbR * 1.4) {
                    const starCol = (s % 4 === 0) ? orbGlowColor : whiteCol;
                    plot(sx, sy, starCol);
                    if (s % 7 === 0 && size >= 64) {
                        plot(sx - 1, sy, orbGlowColor);
                        plot(sx + 1, sy, orbGlowColor);
                        plot(sx, sy - 1, orbGlowColor);
                        plot(sx, sy + 1, orbGlowColor);
                    }
                }
            }
        }

        // Helper for geometric ridge heightmap
        const makeRidge = (numPeaks, baseH, amp) => {
            const pts = [];
            for (let i = 0; i <= numPeaks; i++) {
                pts.push({
                    x: (i / numPeaks) * size,
                    y: baseH - (i % 2 === 0 ? 0.2 : 0.8) * amp - Math.random() * amp * 0.45
                });
            }
            return pts;
        };

        const sampleRidge = (pts, x) => {
            for (let i = 0; i < pts.length - 1; i++) {
                if (x >= pts[i].x && x <= pts[i + 1].x) {
                    const t = (x - pts[i].x) / Math.max(0.001, pts[i + 1].x - pts[i].x);
                    return {
                        y: pts[i].y + (pts[i + 1].y - pts[i].y) * t,
                        slope: (pts[i + 1].y - pts[i].y) / Math.max(1, pts[i + 1].x - pts[i].x)
                    };
                }
            }
            return { y: pts[pts.length - 1].y, slope: 0 };
        };

        // 2. Scene Rendering
        if (scene === 'mountain') {
            const layers = 4;
            const mtnRamp = (timeOfDay === 'night')
                ? [pal.black, rDark[0], rBlue[0], rPurple[1]]
                : (timeOfDay === 'morning' ? [rDark[0], rPurple[1], rPink[2], rOrange[2]] : [rDark[0], rBlue[0], rTeal[1], rGray[2]]);

            for (let l = 0; l < layers; l++) {
                const depthT = l / (layers - 1); // 0 = far, 1 = near
                const baseH = size * (0.48 + depthT * 0.28);
                const amp = size * (0.24 - depthT * 0.06);
                const pts = makeRidge(3 + l, baseH, amp);
                const snowLine = baseH - amp * 0.68;

                for (let x = 0; x < size; x++) {
                    const hit = sampleRidge(pts, x);
                    const startY = Math.max(0, Math.floor(hit.y));
                    const isLitFacet = hit.slope > 0 ? (orbX > size * 0.5) : (orbX <= size * 0.5);
                    for (let y = startY; y < size; y++) {
                        const vertT = (y - startY) / Math.max(1, size - startY);
                        let shadeT = (1.0 - depthT * 0.72) * 0.85 - vertT * 0.35 + (isLitFacet ? 0.12 : -0.1);
                        let col = sampleRamp(mtnRamp, Math.max(0, Math.min(1, shadeT)), currentMode);
                        // Geometric snow cap on far/tall peaks
                        if (l <= 1 && y < snowLine && timeOfDay !== 'night') {
                            const capT = Math.max(0, 1.0 - (y - startY) / Math.max(1, snowLine - startY));
                            const snowTarget = timeOfDay === 'morning' ? rYellow[rYellow.length - 1] : whiteCol;
                            col = (currentMode === 'highcolor') ? blendColor(col, snowTarget, 0.55 + capT * 0.35) : snowTarget;
                        }
                        plot(x, y, col);
                    }
                }
            }
        }
        else if (scene === 'pines') {
            // Soft distant hills first
            const hillYBase = size * 0.62;
            const hillRamp = (timeOfDay === 'night') ? [pal.black, rDark[0], rTeal[0]] : [rGreen[0], rTeal[1], rGreen[2]];
            for (let x = 0; x < size; x++) {
                const hy = Math.floor(hillYBase + Math.sin(x * 0.06) * size * 0.05);
                for (let y = hy; y < size; y++) {
                    const t = Math.max(0.1, 0.8 - ((y - hy) / Math.max(1, size - hy)) * 0.5);
                    plot(x, y, sampleRamp(hillRamp, t, currentMode));
                }
            }

            // 3 depth layers of geometric pine trees
            const pineRamp = (timeOfDay === 'night')
                ? [pal.black, rDark[0], rTeal[0], rGreen[0]]
                : [rDark[0], rGreen[0], rGreen[1], rGreen[2]];

            for (let l = 0; l < 3; l++) {
                const depthT = l / 2;
                const treeCount = 4 + l * 2;
                const treeH = size * (0.24 + depthT * 0.14);
                const treeW = size * (0.14 + depthT * 0.08);
                const baseY = size * (0.72 + depthT * 0.24);

                for (let t = 0; t < treeCount; t++) {
                    const tx = ((t + 0.5 + (Math.random() - 0.5) * 0.45) / treeCount) * size;
                    const th = treeH * (0.85 + Math.random() * 0.3);
                    const tw = treeW * (0.85 + Math.random() * 0.25);
                    const topY = baseY - th;

                    // Trunk
                    const trunkW = Math.max(1, tw * 0.14);
                    for (let py = Math.floor(baseY - th * 0.2); py < size; py++) {
                        for (let px = Math.floor(tx - trunkW); px <= Math.ceil(tx + trunkW); px++) {
                            plot(px, py, sampleRamp(rBrown, 0.25 + depthT * 0.15, currentMode));
                        }
                    }

                    // 3 stacked geometric triangles per pine tree
                    for (let tier = 0; tier < 3; tier++) {
                        const tierTop = topY + tier * (th * 0.22);
                        const tierBot = tierTop + th * (0.36 + tier * 0.06);
                        const tierHalfW = tw * (0.35 + tier * 0.22);

                        for (let py = Math.floor(tierTop); py <= Math.ceil(tierBot); py++) {
                            const fracY = (py - tierTop) / Math.max(1, tierBot - tierTop);
                            const halfSpan = tierHalfW * fracY;
                            for (let px = Math.floor(tx - halfSpan); px <= Math.ceil(tx + halfSpan); px++) {
                                const nx = (px - tx) / Math.max(1, halfSpan);
                                const shade = Math.max(0.05, Math.min(0.95, (1.0 - depthT * 0.35) * 0.75 - nx * 0.22 - fracY * 0.2));
                                plot(px, py, sampleRamp(pineRamp, shade, currentMode));
                            }
                        }
                    }
                }
            }
        }
        else if (scene === 'dock') {
            // Distant shoreline ridge
            const shorePts = makeRidge(4, horizonY, size * 0.08);
            const shoreRamp = (timeOfDay === 'night') ? [pal.black, rDark[0]] : [rDark[0], rGreen[0], rTeal[1]];
            for (let x = 0; x < size; x++) {
                const hit = sampleRidge(shorePts, x);
                for (let y = Math.floor(hit.y); y <= Math.ceil(horizonY); y++) {
                    plot(x, y, sampleRamp(shoreRamp, 0.45, currentMode));
                }
            }

            // Lake Water with sky + sun/moon reflection
            const waterBase = (timeOfDay === 'night') ? rBlue[0] : (timeOfDay === 'morning' ? rPurple[1] : rBlue[1]);
            for (let y = Math.floor(horizonY); y < size; y++) {
                const wy = (y - horizonY) / Math.max(1, size - horizonY);
                const ripple = Math.sin(y * 0.55) * 2.5 * (0.3 + wy);
                for (let x = 0; x < size; x++) {
                    const skySampleY = Math.max(0, horizonY - (y - horizonY) * 1.1);
                    const skyT = skySampleY / Math.max(1, horizonY);
                    let refCol = sampleRamp(skyRamp, skyT, currentMode);
                    let col = (currentMode === 'highcolor')
                        ? blendColor(refCol, waterBase, 0.38 + wy * 0.32)
                        : sampleRamp([refCol, waterBase], 0.45 + wy * 0.3, currentMode);

                    // Shimmering orb reflection column
                    const rxDist = Math.abs((x + ripple) - orbX);
                    if (rxDist < orbR * (0.7 + wy * 0.5) && Math.sin(y * 0.9 + x * 0.2) > -0.25) {
                        col = (currentMode === 'highcolor') ? blendColor(col, orbColor, 0.65 - wy * 0.3) : orbColor;
                    }
                    plot(x, y, col);
                }
            }

            // Perspective Wooden Dock
            const dockTopY = Math.floor(horizonY + size * 0.06);
            const dockBotY = size - 1;
            const dockTopHalfW = size * 0.07;
            const dockBotHalfW = size * 0.26;
            const dockCenterX = size * 0.5;

            for (let y = dockTopY; y <= dockBotY; y++) {
                const t = (y - dockTopY) / Math.max(1, dockBotY - dockTopY);
                const halfW = dockTopHalfW + (dockBotHalfW - dockTopHalfW) * t;
                const plankSpacing = Math.max(2, 2 + t * (size * 0.06));
                const isPlankGap = (Math.floor((y - dockTopY) % plankSpacing) === 0);

                for (let x = Math.floor(dockCenterX - halfW); x <= Math.ceil(dockCenterX + halfW); x++) {
                    if (isPlankGap || x === Math.floor(dockCenterX - halfW) || x === Math.ceil(dockCenterX + halfW)) {
                        plot(x, y, pal.black);
                    } else {
                        const nx = (x - dockCenterX) / Math.max(1, halfW);
                        const woodShade = Math.max(0.15, Math.min(0.9, 0.62 - nx * 0.18 + t * 0.15));
                        plot(x, y, sampleRamp(rBrown, woodShade, currentMode));
                    }
                }
            }

            // Dock pilings (posts)
            [0.25, 0.72].forEach(pt => {
                const py = dockTopY + (dockBotY - dockTopY) * pt;
                const halfW = dockTopHalfW + (dockBotHalfW - dockTopHalfW) * pt;
                const postH = Math.max(4, size * (0.06 + pt * 0.05));
                const postW = Math.max(1, Math.floor(size * (0.015 + pt * 0.01)));
                [-1, 1].forEach(side => {
                    const pxCenter = dockCenterX + side * (halfW + postW * 0.5);
                    for (let y = Math.floor(py - postH); y <= Math.ceil(py + 1); y++) {
                        for (let x = Math.floor(pxCenter - postW); x <= Math.ceil(pxCenter + postW); x++) {
                            plot(x, y, sampleRamp(rRust, x < pxCenter ? 0.55 : 0.25, currentMode));
                        }
                    }
                });
            });
        }
        else if (scene === 'desert') {
            const sandRamp = (timeOfDay === 'night')
                ? [pal.black, rDark[0], rPurple[1], rBlue[1]]
                : (timeOfDay === 'morning' ? [rRust[0], rOrange[1], rPink[2], rYellow[2]] : [rRust[0], rBrown[1], rOrange[2], rYellow[3]]);

            // Distant flat-topped geometric mesa
            const mesaY = Math.floor(size * 0.48);
            const mesaLeft = size * 0.18;
            const mesaRight = size * 0.52;
            for (let y = mesaY; y < size * 0.65; y++) {
                const expand = (y - mesaY) * 0.45;
                for (let x = Math.floor(mesaLeft - expand); x <= Math.ceil(mesaRight + expand); x++) {
                    plot(x, y, sampleRamp(sandRamp, 0.25, currentMode));
                }
            }

            // 4 sweeping geometric sand dunes
            for (let d = 0; d < 4; d++) {
                const depthT = d / 3;
                const baseDuneY = size * (0.52 + depthT * 0.28);
                const phase = d * 1.9 + 0.5;
                const amp = size * (0.07 + depthT * 0.03);
                for (let x = 0; x < size; x++) {
                    const waveY = baseDuneY + Math.sin((x / size) * Math.PI * (1.5 + d * 0.3) + phase) * amp;
                    const slope = Math.cos((x / size) * Math.PI * (1.5 + d * 0.3) + phase);
                    const startY = Math.floor(waveY);
                    for (let y = startY; y < size; y++) {
                        const vertT = (y - startY) / Math.max(1, size - startY);
                        const lit = slope > 0 ? 0.15 : -0.15;
                        const shade = Math.max(0.05, Math.min(0.98, 0.72 - depthT * 0.15 + lit - vertT * 0.35));
                        plot(x, y, sampleRamp(sandRamp, shade, currentMode));
                    }
                }
            }
        }

        // 3. Optional Picture Frame
        if (hasFrame) {
            const fw = Math.max(2, Math.floor(size * 0.065));
            const frameRamp = pal.ramps.brown || pal.ramps.darkGray;
            for (let y = 0; y < size; y++) {
                for (let x = 0; x < size; x++) {
                    if (x < fw || x >= size - fw || y < fw || y >= size - fw) {
                        const isOuter = (x === 0 || x === size - 1 || y === 0 || y === size - 1);
                        const isInner = (x === fw - 1 || x === size - fw || y === fw - 1 || y === size - fw);
                        const isHighlight = (x === 1 || y === 1);
                        let col;
                        if (isOuter || isInner) col = pal.black;
                        else if (isHighlight) col = sampleRamp(frameRamp, 0.85, currentMode);
                        else col = sampleRamp(frameRamp, 0.45, currentMode);
                        setPixel(data, (y * size + x) * 4, applyBright(col));
                    }
                }
            }
        }
    }


};


if (typeof window !== 'undefined') {
    window.RetroTileEngine = RetroTileEngine;
}

if (typeof module !== 'undefined' && module.exports) {
    module.exports = RetroTileEngine;
}