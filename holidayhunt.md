# Christmas Village Hunt — Design & Reference Guide

A first-person 3D holiday exploration and snowball-combat game built into **Holiday Simulator Pro** (`village-hunt.html` / `js/villageHunt.js`).

---

## Core Gameplay Loop

- **20 Total Stages** — selectable from the starting-stage dropdown on the intro screen.
- **Objective** — Collect every **Cosmic Orb** on the stage to open the giant **Swirling Portal**. Entering the portal advances to the next stage (powerups reset on stage transition).
- **Health** — **4 Hearts** (lives). Getting hit triggers a pulsing red vignette and **2.6s** of invincibility. Losing all 4 hearts displays the **Game Over** screen with a retry option.
- **Weapons** — Throw glowing **snowballs** (`Click` or `F`) to defeat enemies. Pick up floating single snowballs or **5-snowball atom clusters** scattered throughout every stage.
- **Controls** — `WASD` / Arrow keys to move, `Shift` to sprint, `Space` to open/close doors, `Click` or `F` to throw snowballs, `M` to toggle the live minimap, mouse click for free-look, `Esc` to release mouse look.
- **Live Minimap** — Displays the current stage geometry (streets/buildings, boardwalks/decks/gazebos/platforms, factory rooms/conveyors, city blocks, forest huts, or hotel lobby/conference wing), uncollected **Cosmic Orbs**, **Enemies**, the active **Portal**, and the player arrow.

---

## Stages Overview (01–20)

| Stage | Environment / Layout | Background | Time of Day | Weather | Orbs | Evil Robots | Evil Snowmen |
| :--- | :--- | :--- | :--- | :--- | :---: | :---: | :---: |
| **01** | Christmas Village | Pine Forest | Day | Snowing | 10 | 3 | 0 |
| **02** | Christmas Village *(Brick Plaza Fountain)* | Pine Forest | Night | Snowing | 15 | 5 | 0 |
| **03** | Woodland Boardwalk Lookout | Pine Forest | Day | Clear | 14 | 4 | 0 |
| **04** | Woodland Boardwalk Lookout | Pine Forest | Dusk | Raining | 14 | 5 | 0 |
| **05** | Holiday Toy Factory *(Variant 1)* | Pine Forest | Day | Clear | 16 | 5 | 2 |
| **06** | Holiday Toy Factory *(Variant 2: Night Shift)* | Pine Forest | Night | Snowing | 16 | 6 | 3 |
| **07** | Big City Downtown | Mountains | Dusk | Clear | 18 | 6 | 3 |
| **08** | Big City Downtown *(Snowy Metropolis)* | Mountains | Night | Snowing | 18 | 7 | 4 |
| **09** | Forest with Wooden Huts | Pine Forest | Day | Clear | 16 | 5 | 4 |
| **10** | Forest with Wooden Huts *(Misty)* | Pine Forest | Night | Foggy | 16 | 6 | 5 |
| **11** | Grand Hotel Lobby & Conference Wing | Pine Forest | Day | Clear | 16 | 5 | 4 |
| **12** | Grand Hotel Lobby & Conference Wing | Pine Forest | Night | Snowing | 16 | 6 | 5 |
| **13** | Holiday Multiplex Movie Theater | Mountains | Night | Clear | 16 | 5 | 4 |
| **14** | Holiday Multiplex Movie Theater *(Snowy)* | Mountains | Night | Snowing | 16 | 7 | 5 |
| **15** | Modern Decorated Neighborhood | Pine Forest | Night | Snowing | 16 | 6 | 4 |
| **16** | Modern Decorated Neighborhood *(Dusk)* | Pine Forest | Dusk | Clear | 16 | 7 | 5 |
| **17** | Galleria Glass-Roof Mall *(2 Floors + Ice Rink)* | Pine Forest | Day | Clear | 18 | 7 | 5 |
| **18** | Galleria Glass-Roof Mall *(Night Snowy)* | Pine Forest | Night | Snowing | 18 | 8 | 6 |
| **19** | Grand Deep-Sea Aquarium *(Daylight Reef)* | Ocean Island | Day | Clear | 20 | 7 | 5 |
| **20** | Grand Deep-Sea Aquarium *(Night Glass Tunnel)* | Ocean Island | Night | Clear | 20 | 8 | 6 |

---

## Stage Details

### Stages 01–03 & 14–20 — Christmas Village
- Procedurally generated neighborhood arranged around **Main Street** and **Evergreen Ave** with sidewalks, dashed lane lines, glowing streetlamps, and snowy pine trees.
- **Enterable Houses & Shops**:
  - Openable doors (`Space` prompt), multiple rooms, furniture, glowing fireplaces, randomized **wallpaper patterns and colors**, and **1-story & 2-story houses** (lofts or upper hallways with extra bedrooms connected by walkable staircases flush to the 2nd floor).
  - Living rooms include procedurally generated **Christmas trees** (randomized species, colors, ornaments, garlands, lights, and toppers — **no** "tree on fire", **no** "waterfall" topper, **no** miniature villages or train sets around the base, and hard-clamped height below `2.75m` so toppers never clip ceilings or 2F slabs).
  - Enemies stay strictly outdoors and cannot enter buildings.
- **Stage 01**: Pine forest background, daytime snowy scene, Evil Robots only (`3`), `10` Cosmic Orbs.
- **Stage 02**: Pine forest background, nighttime snowy scene, more Evil Robots only (`5`), `15` Cosmic Orbs.
- **Stage 03**: Replaces the central square tree with an animated **Brick Plaza Water Fountain**. Uses randomized background/time/weather, `4` Evil Robots, `4` Evil Snowmen, and `17` Cosmic Orbs.
- **Stages 14–20**: Randomized background (`mountains`, `pine-forest`, `redwood-forest`, `birch-forest`, or `ocean-island`), time of day (`day`, `dusk`, `night`), and weather (`clear`, `snowing`, `raining`, `foggy`), with scaling enemies (`1 + stage` robots and `1 + stage` snowmen) and `17` Cosmic Orbs.
- **Portal Location**: Town Square (`0, -8.5`).

### Stages 04 & 05 — Woodland Boardwalk Lookout
- Elevated weathered-plank **straight wooden boardwalks** (`y = 0.85m`) with continuous 3-slat cedar railings, dark cap handrails, support pilings, and sleek dark trail lamp posts mounted strictly outside the outer railings.
- **5 Connected Scenic Lookout Decks**:
  1. **South Entry Deck** (spawn point looking straight down the trail)
  2. **Central Grand Tree Lookout** featuring a large Christmas tree (`scale = 2.65`) atop an octagonal timber plinth
  3. **West Gazebo Lookout** with a hexagonal wooden gazebo, shingle roof, and hanging lantern
  4. **East High-Platform Lookout** with a walkable wooden stairway and continuous sloped railings leading to an upper observation platform (`y = 3.85m`)
  5. **North Scenic Overlook** (expanded deck with a second wooden gazebo and a rear stairway leading to an elevated platform at `y = 3.25m`)
- Dense instanced deciduous woodland trees (olive/russet canopies), evergreen pines, and undergrowth framing the walkways on an earthy forest floor.
- **Stage 04**: Daytime, Clear (`4` robots, `2` snowmen, `14` orbs).
- **Stage 05**: **Dusk**, **Always Raining** (`5` robots, `3` snowmen, `14` orbs).
- **Portal Location**: In front of the Grand Christmas Tree (`0, 8.2`).

### Stages 06 & 07 — Holiday Toy Factory
- Large open **Main Assembly Floor** with steel roof trusses, overhead pendant lights, and **large panoramic mullioned windows** revealing a 3D pine forest outside.
- **Animated Moving Conveyor Belts**:
  - Scrolling ribbed treads with yellow/accent side rails carrying wrapped gift boxes, oversized ornaments, and spinning metallic gears.
  - **Large feeder machines** at the source end with **clear glass vertical drop tubes** rising flush into the ceiling (`6.6m`) — parts visibly drop down through the glass tubes with gravity easing and land directly on the moving belts before exiting into machine chutes.
- **Connected Rooms**:
  - Two West rooms (**West Packing Room**, **Ornament Lab**) with forest-facing windows and crate stacks.
  - A long **East Corridor** (`48m`) with north/south forest windows leading to three rooms: **Control Room** (glowing console desk), **Elf Workshop** (with a Christmas tree), and **Gift Storage Vault**.
- **Stage 06 (Variant 1)**: Daytime, Clear, red industrial machinery, 3 conveyors (`6` robots, `3` snowmen, `16` orbs).
- **Stage 07 (Variant 2 — Night Shift)**: Nighttime, Snowing, teal/blue machinery with cooler lighting, 4 faster rearranged conveyors (`7` robots, `4` snowmen, `16` orbs).
- **Portal Location**: Center of the Main Assembly Floor (`0, 0`).

### Stages 08 & 09 — Big City Downtown
- Wide urban avenue grid with sidewalks, dashed lane stripes, crosswalks, glowing streetlamps, and a **Central City Plaza** with a grand downtown Christmas tree.
- **8 Large Multi-Story Buildings with Built-In Ground-Floor Shops**:
  - Ground floors are enterable shops directly beneath illuminated skyscraper towers (`22m–36m` tall): **Holiday Bakery**, **Metro Books**, **Starlight Café**, **Toy Emporium**, **Winter Arcade**, **Alpine Gear**, **City Cinema**, and **Gift Gallery**.
  - Each built-in shop features an open doorway, glowing cornice sign, interior counter, ceiling light, and a Cosmic Orb.
- **Alleyways**:
  - `4.5m`-wide alleys between lined-up buildings featuring metal side service doors, green dumpsters, cardboard/crate junk piles, overhead service bulbs, and **randomized neon spray graffiti** (`XMAS`, `NOEL`, `HO HO`, `JOY`, `SNOW`, `2026`, `PEACE`, `CITY`, `★`) styled after the train tunnel.
- **Outer Perimeter**: Continuous ring of tall illuminated buildings lined up edge-to-edge along all four sides to naturally enclose the city.
- **Stage 08**: Dusk, Clear, Mountains background (`7` robots, `4` snowmen, `18` orbs).
- **Stage 09**: Night, Snowing, Mountains background (`8` robots, `5` snowmen, `18` orbs).
- **Portal Location**: Central City Plaza (`0, -7.5`).

### Stages 10 & 11 — Forest with Wooden Huts
- Deep evergreen forest surrounding a central **animated campfire clearing** (flickering flame cones and stone fire ring) with dirt trails radiating outward.
- **6 Enterable Rustic Wooden Huts**:
  - **Pinewood Hut**, **Cedar Cabin**, **Timber Lodge**, **Mossy Hut**, **Birch Outpost**, and **Ranger Cabin** — built with cedar log walls, pitched shingle roofs, glowing yellow windows, open doorways, plank floors, warm interior lanterns, and hidden Cosmic Orbs.
- Clear spawn corridor (`0, 9.5`) kept free of overhanging trees.
- **Stage 10**: Day, Clear (`5` robots, `6` snowmen, `16` orbs).
- **Stage 11**: Night, Foggy (`6` robots, `7` snowmen, `16` orbs).
- **Portal Location**: Campfire Clearing (`0, -5.5`).

### Stages 12 & 13 — Grand Hotel Lobby & Conference Wing
- Two-story marble atrium (`44 × 36m`, `9.8m` high) with panoramic front windows, front reception desk, lobby Christmas tree, grand brass circular chandelier, and red runner carpet.
- **Giant Grand Center Stairway**: `6.0m`-wide red-carpeted staircase with sloped brass/wood railings ascending to the upper mezzanine (`y = 4.6m`).
- **Upper-Level Conference Wing**: 4 enterable conference rooms overlooking the atrium (**West Strategy Room**, **NW Boardroom**, **NE Summit Hall**, **East Keynote Room**), each with long conference tables, glowing presentation screens, and Cosmic Orbs.
- **First-Floor Grand Conference Hall** *(behind the staircase)*:
  - Accessed through propped-open mahogany/brass **double doors** (`4.4m` wide) labeled `GRAND CONFERENCE HALL`.
  - Spacious `36 × 24m` banquet hall with warm carpet, ceiling lights, rows of **banquet/conference tables** with white tablecloths and chairs, a **raised presentation stage** with lectern and giant glowing **projector screen** (`HOLIDAY SUMMIT 2026`), and linen **buffet stations** with silver chafing dishes and brass heat-lamp canopies along both side walls.
- **Stage 12**: Day, Clear (`5` robots, `4` snowmen, `16` orbs).
- **Stage 13**: Night, Snowing (`6` robots, `5` snowmen, `16` orbs).
- **Portal Location**: Grand Hotel Lobby (`0, 4.0`).

---

## Enemies

When defeated, every enemy **explodes into bouncing, rotating parts** that gradually fade away over **5 seconds**, accompanied by a burst of glowing additive light particles (orange/gold for robots, frosty cyan/white for snowmen), and drops an item.

| Enemy | Appearance | HP | Speed | Behavior |
| :--- | :--- | :---: | :---: | :--- |
| **Evil Robot** | Shiny polished silver chassis & chrome limbs, glowing red visor, antenna tip | `2` | `3.1` | Patrols in one direction for `2.0–4.5s`, then picks a random new direction. Changes direction on collision. |
| **Evil Snowman** | Stacked snowballs, glowing red eyes, carrot nose, top hat | `1` | `2.35` wander / `3.85` chase | Wanders randomly until the player is within **`14m`**, then actively chases. **On contact with the player**, immediately reverses direction and wanders randomly like a robot for **`3.0s`** before resuming chase. |
| **Raccoon** | Low-poly faceted gray/cream raccoon with dark bandit mask, pointed ears, striped tail, and articulated running limbs (`2` per stage near gift boxes) | `2` | `2.9` wander / `4.55` flee | Wanders randomly like the robot until near an unopened **Floating Gift Box**, then **grabs the present** in both arms and **sprints away from the player** with a full running animation. Defeating the raccoon drops the gift box behind. |

---

## Powerups

All active powerups last until the **current stage is completed** (entering the portal clears them).

| Powerup | Card Look | Effect | Stacking Rule |
| :--- | :--- | :--- | :--- |
| **Triple Shot** | Blue/indigo card showing 3 snowballs in a spread fan | Fires **3 snowballs at once** (`-22°`, `0°`, `+22°`) while still consuming only **1 snowball ammo**. | **Weapon slot** — replaces other weapon powerup if active. |
| **Power Shot (2×)** | Deep blue card with glowing blue orb & speed streaks | Throws **glowing blue snowballs** much faster (`36` vs `22`), farther (lower gravity), and deals **2× damage**. | **Weapon slot** — replaces other weapon powerup if active. |
| **Rapid Fire** | Amber/orange card with rapid burst streaks | Holding the fire button continuously fires snowballs, consuming only **0.25 snowballs per shot** (4 shots = 1 snowball; ammo displays as a decimal). | **Weapon slot** — replaces other weapon powerup if active. |
| **Scatter Shot** | Magenta/purple card with bursting impact sparks | Shoots like a normal snowball, and on hitting an enemy **3 secondary snowballs** burst outward from the impact point in different directions and damage other enemies. | **Weapon slot** — replaces other weapon powerup if active. |
| **Speed Boost** | Emerald green card with wind streaks & lightning chevron (`STACKABLE`) | Increases player movement and sprint speed by **55%**. | **Independent slot** — stacks with any weapon powerup. |

---

## Cheat Codes

Press **`C`** during gameplay to open the **Cheats** dialog (pauses the game; click **`✕`** or press **`Esc`** to close and resume):

| Cheat Code | Effect |
| :--- | :--- |
| `lotsammo` | Adds **+100 snowballs** to your inventory. |
| `rapid` | Grants the **Rapid Fire** powerup. |
| `gottagofast` | Grants the **Speed Boost** powerup. |
| `spreadthelove` | Grants the **Triple Shot** powerup. |
| `poweredup` | Grants the **Power Shot (2×)** powerup. |
| `spreadout` | Grants the **Scatter Shot** powerup. |

---

## Other Items & Pickups

| Item | Appearance | Effect |
| :--- | :--- | :--- |
| **Cosmic Orb** | Large floating glowing cosmic orb with shimmering halo | Main stage objective. Collecting all orbs spawns the **Swirling Portal**. Shown as bright purple/gold dots on the minimap (gold = elevated/2F). |
| **Floating Gift Box** | Solid floating present with randomized shape, size, wrap color, ribbon, and 4-loop bow (~5 per stage) | Blocks walking through it. Shoot it with a **snowball** to pop the lid off (tumbles & fades), shower additive light particles, and launch **3–7 Gem Stones**. |
| **Gem Stone** | Semi-translucent, glass-like faceted floating jewel in randomized colors | Burst out of opened gift boxes (3–7 per box) and settle into a bobbing float. Tracked by the **💎 Gem counter** at the top of the screen (persists across stages). |
| **Single Snowball** | Floating glowing white snowball | Adds **`+1`** snowball ammo. |
| **5-Snowball Atom Cluster** | Glowing snowball nucleus with 4 orbiting glowing electron snowballs | Adds **`+5`** snowball ammo. |
| **Heart** | Extruded, beveled glowing red 3D heart, gently rotating | Restores **`+1` life** (up to max `4` hearts). |
| **Golden Heart** *(rare)* | Extruded, beveled glowing golden 3D heart, gently rotating | Restores **all `4` lives** immediately. |
| **Swirling Portal** | Giant glowing purple/cyan shader-animated vortex ring | Appears once all Cosmic Orbs are found; walking into it advances to the next stage (clearing Stage 20 wins the run). |

---

## Situational Enemy Drop Rules

Whenever an enemy is defeated, `spawnEnemyDrop()` evaluates these conditions **in priority order**:

1. **Out of snowballs (`snowballAmmo === 0`)**: **Always** drops a **5-Snowball Atom Cluster**.
2. **Down to 1 heart (`lives === 1`)**: **72%** chance to drop a **Heart** (**18%** of dropped hearts are **Golden Hearts** restoring all 4 lives).
3. **Low on snowballs (`snowballAmmo ≤ 5`)**: Drops a **Single Snowball** (**78%**) or a **5-Snowball Atom Cluster** (**22%**).
4. **Well-stocked (`snowballAmmo > 10`, full `4` hearts, no active weapon powerup)**: **76%** chance to drop a **Powerup card** (`Triple Shot`, `Power Shot`, or `Speed Boost` if not already held), **24%** Single Snowball.
5. **Default balanced drop table**:
   - `38%` Single Snowball
   - `12%` 5-Snowball Atom Cluster
   - `8%` Heart *(only when `lives < 4`; `15%` chance Golden Heart)*
   - `14%` Triple Shot card
   - `14%` Power Shot card
   - `14%` Speed Boost card
