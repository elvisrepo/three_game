workspace "Floodgate v3" "Current architecture of the Floodgate browser game." {
    model {
        player = person "Player" "Plays the single-player campaign in a desktop browser."

        floodgate = softwareSystem "Floodgate" "Browser-based isometric action RPG with a development Spell Lab." {
            origin = container "Static Asset Origin" "Serves the HTML, JavaScript, styles, and game assets." "HTTP static hosting"
            gameClient = container "Browser Game" "Runs gameplay, input, menus, rendering, and save orchestration in the browser." "TypeScript, JavaScript, DOM, Three.js" {
                gameShell = component "Game Shell" "Routes input, starts the campaign or development Spell Lab, advances the simulation, and updates the HUD." "src/main.ts"
                gameplay = component "Gameplay Simulation" "Owns combat, navigation, progression, loot, and the live encounter." "src/game.ts and gameplay modules"
                campaignMenus = component "Menus and Save Orchestration" "Handles settings, Continue, characters, vault transfers, named checkpoints, and save import and export." "src/menu.ts"
                saveRepository = component "Save Repository" "Validates and migrates snapshots and writes checkpoints, character backpacks, vault transfers, and preferences." "src/saves.ts"
                campaignAudio = component "Campaign Audio" "Loads original campaign sound cues and plays them through Web Audio after player input." "src/campaign-audio.ts"
                arenaView = component "Arena View" "Handles camera, picking, animation, and the main WebGL renderer. Loads the development Lab runtimes on demand." "src/scene.ts, Three.js"
                cinematicLab = component "Cinematic Lab Runtime" "Plays authored spell timelines through the main WebGL view." "src/cinematic-vfx/runtime.js" "Development only"
                gen2Lab = component "Gen 2 Lab Runtime" "Draws authored effects on its own canvas using WebGPU or the Three.js WebGL 2 backend." "src/gen2-vfx/runtime.js, Three.js" "Development only"
            }
            localSaves = container "Browser Save Store" "Keeps campaign checkpoints, character gear, a shared City Vault, and preferences in the browser's origin-scoped storage." "IndexedDB" "Database"
        }

        player -> floodgate "Plays"
        player -> gameShell "Controls the game and reads the HUD"
        player -> campaignMenus "Manages characters, the vault, saves, and settings"
        gameClient -> origin "Loads the game bundle and assets from" "HTTP(S)"
        gameShell -> gameplay "Routes gameplay commands, steps the encounter, and reads state"
        gameShell -> campaignAudio "Starts audio and stops playback on encounter reset"
        gameplay -> campaignAudio "Emits cues for combat, passage opens, and loot claims via the game shell"
        gameShell -> arenaView "Supplies state and routes picking, camera, and Lab commands"
        gameShell -> campaignMenus "Initializes menus and requests campaign Continue writes"
        campaignMenus -> gameplay "Restores checkpoints and reads progress"
        campaignMenus -> saveRepository "Loads checkpoints and persists characters, transfers, and preferences"
        saveRepository -> localSaves "Reads and writes records" "IndexedDB API"
        arenaView -> gameplay "Reads encounter state for rendering and picking"
        arenaView -> cinematicLab "Loads and drives cinematic casts"
        arenaView -> gen2Lab "Loads and drives Gen 2 casts"
        cinematicLab -> gameplay "Reports hits at authored timing beats"
        gen2Lab -> gameplay "Reports hits at authored timing beats"

        deploymentEnvironment "Production" {
            deploymentNode "Static Web Host" "Publishes the Vite production bundle." "Static hosting" {
                containerInstance origin
            }
            deploymentNode "Player Browser" "Runs the campaign and keeps saves for the production origin." "Desktop browser" {
                containerInstance gameClient
                containerInstance localSaves
            }
        }

        deploymentEnvironment "Development" {
            deploymentNode "Development Machine" "Runs the local Vite server." "Developer workstation" {
                deploymentNode "Vite Dev Server" "Serves source modules and assets in development mode." "Node.js, Vite" {
                    containerInstance origin
                }
                deploymentNode "Development Browser" "Runs the campaign or Spell Lab and keeps saves for the development origin." "Desktop browser" {
                    containerInstance gameClient
                    containerInstance localSaves
                }
            }
        }
    }

    views {
        systemContext floodgate "FloodgateContext" "The player and the Floodgate system." {
            include *
            autoLayout lr
        }
        container floodgate "FloodgateContainers" "The browser game, local storage, and static asset delivery." {
            include *
            autoLayout lr
        }
        component gameClient "BrowserGameComponents" "The browser game internals, including the development-only Lab runtimes." {
            include *
            autoLayout lr
        }
        deployment floodgate "Production" "ProductionDeployment" "The static production build and the player's browser." {
            include *
            autoLayout lr
        }
        deployment floodgate "Development" "DevelopmentDeployment" "The local Vite server and the development browser." {
            include *
            autoLayout lr
        }
        styles {
            element "Person" {
                shape Person
            }
            element "Database" {
                shape Cylinder
            }
            element "Development only" {
                background #fff0cc
                color #402900
            }
        }
    }

    configuration {
        scope softwaresystem
    }
}
