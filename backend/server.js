import express from "express";
import {Server} from "socket.io";
import http from "http";
import {fileURLToPath} from "url";
import {dirname} from "path";
import {connectDatabase, saveGameToDatabase, getGames, getLandOfWolfGames, getLandOfWolfRoles} from "./database.js";
import {evaluateVotingResults} from "./votingResults.js";

const DISCONNECT_GRACE_DESKTOP_MS = 5000;
const DISCONNECT_GRACE_MOBILE_MS = 60000;
const MOBILE_USER_AGENT_PATTERN = /Android|iPhone|iPad|iPod|Mobile/i;

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
    cors: {
        origin: ['http://localhost:63342', 'https://bread-005.github.io'],
        methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
        allowedHeaders: ['Content-Type', 'Authorization']
    }
});

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const allowedOrigins = ['http://localhost:63342', 'https://bread-005.github.io'];

app.use((request, response, next) => {
    const requestOrigin = request.headers.origin;
    if (allowedOrigins.includes(requestOrigin)) {
        response.header("Access-Control-Allow-Origin", requestOrigin);
    }
    next();
});
app.use(express.static(__dirname));

app.get("/games", async (request, response) => {
    try {
        response.json(await getGames());
    }
    catch (error) {
        console.error("Failed to load games", error);
        response.status(500).json({error: "Failed to load games"});
    }
});

app.get("/the-land-of-wolves/games", async (req, res) => {
    try {
        res.json(await getLandOfWolfGames());
    }
    catch (error) {
        console.error("Failed to load The Land of Wolves games", error);
        res.status(500).json({error: "Failed to get the Land of Wolves games"});
    }
});

app.get("/the-land-of-wolves/roles", async (req, res) => {
    try {
        res.json(await getLandOfWolfRoles());
    }
    catch (error) {
        console.error("Failed to load The Land of Wolves roles", error);
        res.status(500).json({error: "Failed to get the Land of Wolves roles"});
    }
});

let lobbies = [];
let leavingPlayerNames = [];
let allRoles = [];

const MAX_COPIES_PER_ROLE = {"Werewolf": 2, "Mason": 2, "Villager": 3};
// Dusk roles that give out a mark. The mark is named like the role.
const MARK_GIVER_ROLES = ["Assassin", "Instigator"];

function findLobbyByCardId(cardId) {
    return lobbies.find(lobby => lobby.cards.find(card => card.id === cardId));
}

/**
 * Shuffles an array in place (Fisher-Yates) and returns it.
 */
function shuffle(array) {
    for (let index = array.length - 1; index > 0; index--) {
        const randomIndex = Math.floor(Math.random() * (index + 1));
        [array[index], array[randomIndex]] = [array[randomIndex], array[index]];
    }
    return array;
}

/**
 * Picks the role the "Any Random" card turns into.
 * Roles already in the game are excluded, except Werewolf, Mason and Villager up to their limit.
 * Falls back to Villager if no role is left.
 */
function pickAnyRandomRole(selectedRoles) {
    const candidates = allRoles.filter(role => {
        const copiesInGame = selectedRoles.filter(selected => selected.name === role.name).length;
        const maxCopies = MAX_COPIES_PER_ROLE[role.name] ?? 1;
        const isAlreadySelected = selectedRoles.some(selected => selected.id === role.id);
        return !role.name.includes("Random") && !isAlreadySelected && copiesInGame < maxCopies;
    });
    const pickedRole = shuffle(candidates)[0] ?? allRoles.find(role => role.name === "Villager");
    return {...pickedRole, isAnyRandom: true};
}

/**
 * Reduces a lobby to what the join screen needs. No ids and no roles.
 */
function toLobbySummary(lobby) {
    return {
        id: lobby.id,
        name: lobby.name,
        state: lobby.state,
        cards: lobby.cards
            .filter(card => !card.id.includes("-disconnected"))
            .map(card => ({name: card.name, isMiddleCard: card.isMiddleCard}))
    };
}

function getNightOrder(roleName) {
    return allRoles.find(role => role.name === roleName)?.nightOrder;
}

/**
 * A lobby has a dusk phase if any selected role has isDuskRole in roles.json.
 * The role is looked up in allRoles, so the client cannot fake the flag.
 * @param {{name: string}[]} selectedRoles
 * @returns {boolean}
 */
function hasDuskRole(selectedRoles) {
    return selectedRoles.some(role => allRoles.find(role1 => role1.name === role.name)?.isDuskRole === true);
}

// After these answers the Oracle has nothing left to do, so their night action ends at once.
const ORACLE_ANSWER_TYPES_WITHOUT_ACTION = ["keep", "view-none"];

/**
 * A player has seen a random action when they confirmed it.
 * The Oracle action has a second step: the answer (seenAnswerPlayers).
 * @param {object} action
 * @param {string} playerName
 * @returns {boolean}
 */
function hasSeenRandomAction(action, playerName) {
    const hasSeenAction = action.seenPlayers.includes(playerName);
    const hasSeenAnswer = !action.seenAnswerPlayers || action.seenAnswerPlayers.includes(playerName);
    return hasSeenAction && hasSeenAnswer;
}

/**
 * Dusk ends when no player with a dusk action (nightOrder below 0) is still open,
 * every other player has clicked ok (hasDoneDuskAction)
 * and everyone has seen the random actions of those roles (Oracle).
 * Copycat and Doppelganger stop blocking once they have copied, because their startingRole changes.
 * @param {object} lobby
 * @param {object[]} players
 * @returns {boolean}
 */
function areDuskActionsDone(lobby, players) {
    const isAnyDuskActionOpen = players.some(player =>
        !player.hasDoneNightAction &&
        (getNightOrder(player.startingRole) < 0 || !player.hasDoneDuskAction));
    const areDuskRandomActionsSeen = lobby.randomActions
        .filter(action => action.nightOrder < 0)
        .every(action => players.every(player => hasSeenRandomAction(action, player.name)));
    return !isAnyDuskActionOpen && areDuskRandomActionsSeen;
}

/**
 * Gives out all marks that were chosen during dusk, lowest priority first.
 * @param {object} lobby
 */
function applyMarkExchanges(lobby) {
    lobby.pendingMarkExchanges.sort((first, second) => first.priority - second.priority);
    for (const exchange of lobby.pendingMarkExchanges) {
        const target = lobby.cards.find(card => card.name === exchange.targetName);
        target.markChain.push(exchange.mark);
    }
    lobby.pendingMarkExchanges = [];
}

/**
 * True during the phases in which night actions are performed.
 * @param {object} lobby
 * @returns {boolean}
 */
function isNightOrDusk(lobby) {
    return lobby.state === "night" || lobby.state === "dusk";
}

/**
 * Sends the full lobby to its own players only.
 */
function emitToLobby(lobby) {
    io.to(lobby.id).emit("update-lobbies", [lobby]);
}

/**
 * Sends lobby summaries to everyone who is not inside a lobby.
 */
function emitLobbyList() {
    const lobbyIds = lobbies.map(lobby => lobby.id);
    io.except(lobbyIds).emit("update-lobbies", lobbies.map(toLobbySummary));
}

function emitLobbyUpdate(lobby) {
    emitToLobby(lobby);
    emitLobbyList();
}

/**
 * Adds a message to the list that is saved to the database.
 * Only messages sent during the day are saved. The round markers are added explicitly.
 */
function recordDayMessage(lobby, messageObject) {
    if (lobby.state === "day") {
        lobby.tempMessages.push(messageObject);
    }
}

function postSystemChatMessage(lobby, text) {
    const messageObject = {sender: "System", message: text};
    lobby.messages.push(messageObject);
    recordDayMessage(lobby, messageObject);
    io.to(lobby.id).emit("receive-chat-message", messageObject);
    return messageObject;
}

function announceToLobby(lobby, text) {
    io.to(lobby.id).emit("broadcast-message", text);
    return postSystemChatMessage(lobby, text);
}

io.on("connection", async (socket) => {

    socket.emit("update-lobbies", lobbies.map(toLobbySummary));
    socket.emit("init", socket.id);

    function resetCardState(card) {
        card.role = "";
        card.team = "Villager";
        card.hasSeenRole = false;
        card.hasDoneNightAction = false;
        card.hasDoneDuskAction = false;
        card.roleChain = [];
        card.hasSkippedToVote = false;
        card.startingRole = "";
        card.isRevealed = false;
        card.hasClickedConfirm = false;
        card.hasCopiedRole = false;
        card.mayDoLateAction = false;
        card.sawWaitMessage = false;
        card.viewableStartingRole = "";
        card.viewableStartingTeam = "";
        card.isSentinelled = false;
        card.hasMetWerewolves = false;
        card.hasDoneExtraWolfAction = false;
        card.didFirstPart = false;
        card.mainAbility = "";
        card.witchHasViewedCard = false;
        card.viewableCopycatRole = "";
        card.viewableCopycatTeam = "";
        card.bumpedList = [];
        card.hasSeenMark = false;

        if (!card.isMiddleCard) {
            card.vote = "";
            card.dies = false;
            card.voteAmount = 0;
            card.selectedCards = [];
            card.markChain = [];
        }
    }

    function createCard(id, name) {
        const card = {
            id: id,
            name: name,
            isMiddleCard: name.includes("middle-card")
        };
        resetCardState(card);
        return card;
    }

    function findLobbyBySocketId() {
        return findLobbyByCardId(socket.id);
    }

    function getPlayers(lobby) {
        return lobby.cards.filter(card => !card.isMiddleCard);
    }

    function formatTime(seconds) {
        const minutes = Math.floor(seconds / 60);
        const remainingSeconds = seconds % 60;
        return (minutes < 10 ? "0" : "") + minutes + ":" + (remainingSeconds < 10 ? "0" : "") + remainingSeconds;
    }

    function getInvalidNameMessage(name) {
        if (name.includes(":")) {
            return "Your name may not contain ':'";
        }
        if (name.toLowerCase() === "system") {
            return "Your name may not be 'System'";
        }
        if (name.toLowerCase() === "no-one") {
            return "Your name may not be 'No-one'";
        }
        return "";
    }

    socket.on("create-lobby", (playerName) => {
        const invalidNameMessage = getInvalidNameMessage(playerName);
        if (invalidNameMessage) {
            socket.emit("broadcast-message", invalidNameMessage);
            return;
        }
        if (findLobbyBySocketId()) {
            return;
        }

        const lobby = {
            id: crypto.randomUUID(),
            name : playerName + "'s Lobby",
            cards: [],
            state: "waiting",
            selectedRoles: [],
            pendingSwaps: [],
            discussTime: 180,
            remainingDiscussTime: 180,
            messages: [],
            nightTimer: 0,
            winningTeam: "",
            voteResultText: "",
            randomActions: [],
            tempMessages: [],
            selectedEditions: ["base game"],
            oracleAnswer: "",
            oracleAnswerType: "",
            oracleInstruction: "",
            oracleAnswerRevealed: false,
            hasDusk: false,
            duskActionsDone: false,
            pendingMarkExchanges: [],
            round: 0
        }

        for (let i = 0; i < 3; i++) {
            lobby.cards.push(createCard(crypto.randomUUID(), "middle-card" + (i + 1)));
        }
        lobby.cards.push(createCard(socket.id, playerName));
        socket.join(lobby.id);
        lobbies.push(lobby);

        emitLobbyUpdate(lobby);
    });

    socket.on("join-game", ({name, lobbyId}) => {
        const invalidNameMessage = getInvalidNameMessage(name);
        if (invalidNameMessage) {
            socket.emit("broadcast-message", invalidNameMessage);
            return;
        }
        // A double click sends the event twice. Ignore it if the player is already in a lobby.
        if (findLobbyBySocketId()) {
            return;
        }
        const lobby = lobbies.find(l => l.id === lobbyId);
        if (lobby) {
            lobby.cards.push(createCard(socket.id, name));
            socket.join(lobby.id);
            if (isTesting(lobby)) {
                lobby.discussTime = 5;
            }
            announceToLobby(lobby, name + " has joined");
            emitLobbyUpdate(lobby);
        }
    });

    socket.on("disconnect", () => {
        const lobby = findLobbyBySocketId();
        if (lobby) {
            const player = lobby.cards.find(player => player.id === socket.id);
            leavingPlayerNames.push(player.name);
            const isMobile = MOBILE_USER_AGENT_PATTERN.test(socket.handshake.headers["user-agent"] ?? "");
            const graceMilliseconds = isMobile ? DISCONNECT_GRACE_MOBILE_MS : DISCONNECT_GRACE_DESKTOP_MS;

            setTimeout(async () => {
                if (leavingPlayerNames.includes(player.name)) {
                    await handlePlayerLeave(socket.id);
                }
            }, graceMilliseconds);
        }
    });

    socket.on("leave", async () => {
        await handlePlayerLeave(socket.id);
    });

    async function handlePlayerLeave(targetId) {
        const lobby = lobbies.find(l => l.cards.find(player => player.id === targetId));
        if (lobby) {
            announceToLobby(lobby, lobby.cards.find(player => player.id === targetId).name + " has left");
            // Without this the socket keeps receiving messages of the old lobby
            io.sockets.sockets.get(targetId)?.leave(lobby.id);
            if (lobby.state === "waiting" || lobby.state === "select-roles" || lobby.state === "voting-results") {
                if (lobby.state === "voting-results") {
                    const player = lobby.cards.find(player => player.id === targetId);
                    player.id = crypto.randomUUID() + "-disconnected";
                }
                if (lobby.state !== "voting-results") {
                    lobby.cards = lobby.cards.filter(card => card.id !== targetId);
                }

                if (getPlayers(lobby).every(player => player.id.includes("-disconnected"))) {
                    lobby.cards = lobby.cards.filter(player => !player.id.includes("-disconnected"));
                }
                if (getPlayers(lobby).length === 0) lobbies = lobbies.filter(l => l.id !== lobby.id);
            } else {
                const player = lobby.cards.find(player => player.id === targetId);
                player.vote = "No-one";
                player.hasSeenRole = true;
                player.hasSeenMark = true;
                player.hasDoneNightAction = true;
                player.hasDoneDuskAction = true;
                player.hasSkippedToVote = true;
                checkEveryoneHasSeenRole();
                if (lobby.state === "dusk") {
                    startNightIfEveryoneSawMark(lobby);
                }
                checkEveryoneHasSkippedToVote();
                await checkEveryoneHasVoted(player.vote, targetId);
                player.id = crypto.randomUUID() + "-disconnected";
                if (getPlayers(lobby).every(p => p.id.includes("-disconnected"))) {
                    lobbies = lobbies.filter(l => l.id !== lobby.id);
                }
                for (const action of lobby.randomActions) {
                    if (!action.seenPlayers.includes(player.name)) {
                        action.seenPlayers.push(player.name);
                    }
                    if (action.seenAnswerPlayers && !action.seenAnswerPlayers.includes(player.name)) {
                        action.seenAnswerPlayers.push(player.name);
                    }
                }
            }
            const socketTarget = io.sockets.sockets.get(targetId);
            if (socketTarget) {
                socketTarget.leave(lobby.id);
            }
            emitLobbyUpdate(lobby);
        }
    }

    socket.on("request-update-selected-roles", (role) => {
        const lobby = findLobbyBySocketId();
        if (lobby) {
            const index = lobby.selectedRoles.findIndex(r => r.id === role.id);
            if (index > -1) {
                if (lobby.selectedRoles[index].name === "Alpha Wolf") {
                    lobby.cards = lobby.cards.filter(card => card.name !== "middle-card4");
                }
                lobby.selectedRoles.splice(index, 1);
            } else {
                let role1 = role;
                if (role.name === "Add Any Random") {
                    const roles = allRoles.filter(role2 => !lobby.selectedRoles.find(role3 => role2.id === role3.id) && !role2.name.includes("Random"));
                    role1 = shuffle(roles)[0];
                    if (!role1) {
                        return;
                    }
                    role1.randomlyAdded = true;
                }
                lobby.selectedRoles.push(role1);
                if (!lobby.cards.find(card => card.name === "middle-card4") && lobby.selectedRoles.find(r => r.name === "Alpha Wolf")) {
                    lobby.cards.push(createCard(crypto.randomUUID(), "middle-card4"));
                }
            }
            io.to(lobby.id).emit("update-selected-roles", lobby);
        }
    });

    socket.on("suggest-role", ({idRole, isRemoval}) => {
        const lobby = findLobbyBySocketId();
        if (!lobby || lobby.state !== "select-roles") {
            return;
        }
        const host = getPlayers(lobby)[0];
        const sender = lobby.cards.find(card => card.id === socket.id);
        const role = allRoles.find(candidate => candidate.id === idRole);
        const isSelected = lobby.selectedRoles.some(selected => selected.id === idRole);
        if (!role || !sender || sender.id === host.id || isSelected === !isRemoval) {
            return;
        }
        // The client shows chat text as HTML, so player names must be escaped.
        const senderName = sender.name.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
        const verb = isRemoval ? "remove" : "add";
        postSystemChatMessage(lobby, `${senderName} wants to ${verb} ${role.name}`);
        io.to(host.id).emit("role-suggestion", {
            idRole: role.id,
            roleName: role.name,
            senderName: sender.name,
            isRemoval: Boolean(isRemoval)
        });
    });

    socket.on("request-update-selected-editions", (edition) => {
        const lobby = findLobbyBySocketId();
        if (lobby) {
            if (lobby.selectedEditions.find(e => e === edition)) {
                lobby.selectedEditions = lobby.selectedEditions.filter(e => e !== edition);
                lobby.selectedRoles = lobby.selectedRoles.filter(role => role.edition !== edition);
                if (edition === "daybreak") {
                    lobby.cards = lobby.cards.filter(card => card.name !== "middle-card4");
                }
            } else {
                lobby.selectedEditions.push(edition);
            }
            io.to(lobby.id).emit("update-selected-roles", lobby);
        }
    });

    socket.on("start-game", () => {
        const lobby = findLobbyBySocketId();
        if (lobby) {
            lobby.startTime = new Date();
            const anyRandomIndex = lobby.selectedRoles.findIndex(role => role.name === "Any Random");
            if (anyRandomIndex > -1) {
                const anyRandomRole = pickAnyRandomRole(lobby.selectedRoles);
                lobby.selectedRoles[anyRandomIndex] = anyRandomRole;
                if (anyRandomRole.name === "Alpha Wolf" && !lobby.cards.find(card => card.name === "middle-card4")) {
                    lobby.cards.push(createCard(crypto.randomUUID(), "middle-card4"));
                }
            }
            const roleNames = [];
            for (const role of lobby.selectedRoles) {
                roleNames.push(role.name);
            }
            if (!isTesting(lobby)) {
                shuffle(roleNames);
            }

            for (const card of lobby.cards) {
                const role = card.name === "middle-card4" ? "Werewolf" : roleNames[0];
                const team = allRoles.find(role1 => role1.name === role)?.team ?? "";
                card.role = role;
                card.team = team;
                card.roleChain.push(role);
                card.startingRole = role;
                card.mainAbility = role;
                card.viewableStartingRole = role;
                card.viewableStartingTeam = team;
                card.viewableCopycatRole = role;
                card.viewableCopycatTeam = team;

                if (card.name !== "middle-card4") {
                    roleNames.shift();
                }
            }
            const players = getPlayers(lobby);
            lobby.hasDusk = hasDuskRole(lobby.selectedRoles);
            lobby.duskActionsDone = false;
            if (lobby.hasDusk) {
                for (const player of players) {
                    player.markChain.push("Clarity");
                }
            }
            addRandomAction("Oracle", -9, [
                {text: "Would you like to exchange your card with one from the center?", amount: 20},
                {text: "Would you like to view the left center card?", amount: 10},
                {text: "Would you like to view the middle center card?", amount: 10},
                {text: "Would you like to view the right center card?", amount: 10}
            ]);
            const oracleAction = lobby.randomActions.find(action => action.role === "Oracle");
            if (oracleAction) {
                oracleAction.seenAnswerPlayers = [];
            }
            const randomBlobActions = [];
            if (players.length === 3) {
                randomBlobActions.push({text: "Only the Blob itself is part of the Blob.", amount: 3});
            }
            if (players.length > 3) {
                if (players.length % 4 === 1) {
                    randomBlobActions.push({text: ((players.length - 1) / 4) + " players on each side of the Blob, are now part of the Blob.\nBlob keep them and yourself alive in order to win.", amount: 40});
                }
                randomBlobActions.push({text: "The " + Math.floor(players.length / 2 - 0.1) + " players to your left, are now part of the Blob.\nBlob keep them and yourself alive in order to win.", amount: 30});
                randomBlobActions.push({text: "The " + Math.floor(players.length / 2 - 0.1) + " players to your right, are now part of the Blob.\nBlob keep them and yourself alive in order to win.", amount: 30});
            }
            addRandomAction("Blob", 13, randomBlobActions);
            addRandomAction("Mortician", 13.1, [
                {text: "You may look at a card from yourself.", amount: 20},
                {text: "You may look at a card from the neighbor on your left.", amount: 20},
                {text: "You may look at a card from the neighbor on your right.", amount: 20},
                {text: "You may look at a card from one of your neighbors.", amount: 30},
                {text: "You may look at both cards from both of your neighbors.", amount: 10},
            ]);

            lobby.round++;
            lobby.tempMessages = [sendMessage(false, "Round " + lobby.round + " has started")];
            lobby.state = "look-at-role";
            emitLobbyUpdate(lobby);
        }
    });

    socket.on("update-state", (state) => {
        const lobby = findLobbyBySocketId();
        if (lobby) {
            lobby.state = state;
            emitLobbyUpdate(lobby);
        }
    });

    socket.on("reset-lobby", () => {
        const lobby = findLobbyBySocketId();
        if (lobby) {
            lobby.cards = lobby.cards.filter(player => !player.id.includes("-disconnected"));
            for (const card of lobby.cards) {
                resetCardState(card);
            }
            const anyRandomRole = allRoles.find(role => role.name === "Any Random");
            lobby.selectedRoles = lobby.selectedRoles.map(role => role.isAnyRandom ? anyRandomRole : role);
            if (!lobby.selectedRoles.find(role => role.name === "Alpha Wolf")) {
                lobby.cards = lobby.cards.filter(card => card.name !== "middle-card4");
            }
            lobby.state = "waiting";
            lobby.pendingSwaps = [];
            lobby.winningTeam = "";
            lobby.voteResultText = "";
            lobby.randomActions = [];
            lobby.tempMessages = [];
            lobby.oracleAnswer = "";
            lobby.oracleAnswerType = "";
            lobby.oracleInstruction = "";
            lobby.oracleAnswerRevealed = false;
            lobby.hasDusk = false;
            lobby.duskActionsDone = false;
            lobby.pendingMarkExchanges = [];
            emitLobbyUpdate(lobby);
        }
    });

    socket.on("check-has-seen-role", () => {
        checkEveryoneHasSeenRole();
    });

    function checkEveryoneHasSeenRole() {
        const lobby = findLobbyBySocketId();
        if (lobby && lobby.state === "look-at-role") {
            lobby.cards.find(player => player.id === socket.id).hasSeenRole = true;
            const players = getPlayers(lobby);
            if (!players.every(player => player.hasSeenRole)) {
                updateLobby();
                return;
            }
            lobby.state = lobby.hasDusk ? "dusk" : "night";

            // dusk and night cycle
            lobby.nightTimer = 0;
            emitLobbyUpdate(lobby);
            let swapsHappened = false;
            let nightEnds = false;
            let dayDelayScheduled = false;
            const nightCycle = setInterval(() => {
                lobby.nightTimer++;
                lobby.displayText = (lobby.state === "dusk" ? "It is dusk - " : "It is night time - ") + formatTime(lobby.nightTimer);
                emitToLobby(lobby);

                const players = getPlayers(lobby);

                if (!lobby.oracleAnswerRevealed && isOracleAnswerRevealable(lobby, players)) {
                    lobby.oracleAnswerRevealed = true;
                    emitToLobby(lobby);
                }

                if (lobby.cards.find(card => card.isMiddleCard && card.roleChain[0] === "Oracle") && !lobby.oracleAnswer) {
                    const oracleQuestion = lobby.randomActions.find(action => action.role === "Oracle");
                    if (!players.every(player => oracleQuestion.seenPlayers.includes(player.name))) {
                        return;
                    }
                    submitOracleAnswer(shuffle(["yes", "no"])[0]);
                    return;
                }

                if (lobby.state === "dusk") {
                    if (lobby.duskActionsDone) {
                        return;
                    }
                    if (areDuskActionsDone(lobby, players)) {
                        applyMarkExchanges(lobby);
                        lobby.duskActionsDone = true;
                    }
                    return;
                }

                // manage swaps
                if (!swapsHappened) {
                    if (players.every(p => p.startingRole !== "Copycat" && p.startingRole !== "Alpha Wolf" && p.startingRole !== "Robber" && p.startingRole !== "Witch" &&
                        p.startingRole !== "Troublemaker" && p.startingRole !== "Village Idiot" && p.startingRole !== "Drunk"
                        && (p.roleChain[0] !== "Doppelganger" && (p.roleChain[0] !== "Copycat" || p.selectedCards[0]?.role !== "Doppelganger") ||
                            allRoles.find(role => role.name === p.startingRole)?.nightOrder >= 9) || p.hasClickedConfirm)) {
                        lobby.pendingSwaps.sort((a, b) => a.priority - b.priority);
                        for (const swap of lobby.pendingSwaps) {
                            swapCards(lobby, swap.swap);
                        }
                        swapsHappened = true;
                        players.forEach(p => p.mayDoLateAction = true);
                        emitToLobby(lobby);
                    }
                }
                if (!players.every(player => player.hasDoneNightAction)) {
                    return;
                }
                for (const player of players) {
                    for (const action of lobby.randomActions) {
                        if (!hasSeenRandomAction(action, player.name)) {
                            return;
                        }
                    }
                    if (player.bumpedList.length > 0) {
                        return;
                    }
                }
                if (!dayDelayScheduled) {
                    const oneToTenSecondDelay = Math.floor(Math.random() * (10000 - 1000 + 1)) + 1000;
                    setTimeout(() => {
                        nightEnds = true;
                    }, oneToTenSecondDelay);
                    dayDelayScheduled = true;
                }

                if (nightEnds) {
                    clearInterval(nightCycle);
                    lobby.state = "day";
                    io.to(lobby.id).emit("start-day");
                    lobby.remainingDiscussTime = lobby.discussTime;

                    // day cycle
                    const dayCycle = setInterval(() => {
                        lobby.remainingDiscussTime--;
                        lobby.displayText = "It is now day time - " + formatTime(lobby.remainingDiscussTime);

                        if (lobby.remainingDiscussTime === 60) {
                            sendMessage(false, "1 minute left!");
                            io.to(lobby.id).emit("time-warning", 60);
                        }
                        if (lobby.remainingDiscussTime === 30) {
                            sendMessage(false, "30 seconds left!");
                            io.to(lobby.id).emit("time-warning", 30);
                        }
                        if (lobby.remainingDiscussTime <= 0) {
                            clearInterval(dayCycle);
                            lobby.state = "voting";
                            sendMessage(false, "The day is over. Time to vote!");
                            emitLobbyList();
                        }
                        emitToLobby(lobby);
                    }, 1000);
                }
            }, 1000);
        }
    }

    /**
     * Starts the night once every player has looked at their mark.
     * Takes the lobby as a parameter, because a player can also be removed by another socket.
     */
    function startNightIfEveryoneSawMark(lobby) {
        const isDuskFinished = lobby.state === "dusk" && lobby.duskActionsDone;
        if (!isDuskFinished || !getPlayers(lobby).every(player => player.hasSeenMark)) {
            emitToLobby(lobby);
            return;
        }
        lobby.state = "night";
        lobby.nightTimer = 0;
        for (const player of getPlayers(lobby)) {
            player.sawWaitMessage = false;
            if (MARK_GIVER_ROLES.includes(player.startingRole)) {
                // mark givers have no night action: they must click ok once the night starts
                player.hasDoneNightAction = false;
                player.hasClickedConfirm = false;
            }
        }
        emitLobbyUpdate(lobby);
    }

    socket.on("check-has-seen-mark", () => {
        const lobby = findLobbyBySocketId();
        if (lobby && lobby.state === "dusk" && lobby.duskActionsDone) {
            lobby.cards.find(card => card.id === socket.id).hasSeenMark = true;
            startNightIfEveryoneSawMark(lobby);
        }
    });

    /**
     * A player without a dusk action (nightOrder 0 or higher) clicked ok.
     */
    socket.on("has-clicked-dusk-ok", () => {
        const lobby = findLobbyBySocketId();
        if (!lobby || lobby.state !== "dusk") {
            return;
        }
        const player = lobby.cards.find(card => card.id === socket.id);
        if (!player || getNightOrder(player.startingRole) < 0) {
            return;
        }
        player.hasDoneDuskAction = true;
        updateLobby();
    });

    socket.on("has-clicked-ok-or-do-nothing", (hasClickedOk) => {
        const lobby = findLobbyBySocketId();
        if (lobby && isNightOrDusk(lobby)) {
            const player = lobby.cards.find(player => player.id === socket.id);
            if ((player.roleChain[0] === "Doppelganger" || player.roleChain[0] === "Copycat") && !player.hasCopiedRole) {
                if (player.startingRole !== "Copycat" && player.startingRole !== "Doppelganger") {
                    player.hasCopiedRole = true;
                }
                player.sawWaitMessage = false;
                updateLobby();
                if (player.startingRole !== "Oracle") {
                    return;
                }
            }
            if ((player.startingRole === "Alpha Wolf" || player.startingRole === "Mystic Wolf") && !player.hasMetWerewolves &&
                player.roleChain[0] !== "Doppelganger" && (player.roleChain[0] !== "Copycat" || player.selectedCards[0]?.role !== "Doppelganger")) {
                player.hasMetWerewolves = true;
                updateLobby();
                return;
            }
            if ((player.startingRole === "Alpha Wolf" || player.startingRole === "Mystic Wolf") && !player.hasMetWerewolves && !player.hasDoneExtraWolfAction &&
                (player.roleChain[0] === "Doppelganger" || (player.roleChain[0] === "Copycat" || player.selectedCards[0]?.role === "Doppelganger"))) {
                player.hasDoneExtraWolfAction = true;
                updateLobby();
                return;
            }
            if (player.startingRole === "Witch" && !player.didFirstPart && hasClickedOk) {
                player.didFirstPart = true;
                updateLobby();
                return;
            }
            if (player.startingRole === "Paranormal Investigator" && player.team === "Villager" && !player.didFirstPart && hasClickedOk) {
                player.didFirstPart = true;
                updateLobby();
                return;
            }
            player.hasDoneNightAction = true;
            player.hasClickedConfirm = true;
            if (player.startingRole.toLowerCase().includes("wolf")) {
                player.hasMetWerewolves = true;
            }
            updateLobby();
        }
    });

    socket.on("set-has-voted", async (votedPlayerName) => {
        await checkEveryoneHasVoted(votedPlayerName);
    });

    async function checkEveryoneHasVoted(votedPlayerName, voterId = socket.id) {
        const lobby = lobbies.find(l => l.cards.find(card => card.id === voterId));
        if (lobby && lobby.state === "voting") {

            const players = getPlayers(lobby);
            lobby.cards.find(player => player.id === voterId).vote = votedPlayerName;
            emitToLobby(lobby);
            if (!players.every(player => player.vote)) return;

            lobby.state = "voting-results";

            evaluateVotingResults(lobby, players);

            // database game storing
            if (!isTesting(lobby)) {
                await saveGameToDatabase(lobby);
            }

            emitLobbyUpdate(lobby);
            io.to(lobby.id).emit("everyone-voted");

            let lobbyCloseCount = 0;
            const lobbyCloseInterval = setInterval(() => {
                lobbyCloseCount++;
                if (lobby.state !== "voting-results") {
                    clearInterval(lobbyCloseInterval);
                }

                if (lobbyCloseCount > 60 * 10) { // after 10 minutes the lobby closes
                    io.to(lobby.id).emit("broadcast-message", "The lobby closed due to inactivity");
                    io.socketsLeave(lobby.id);
                    lobbies = lobbies.filter(l => l.id !== lobby.id);
                    emitLobbyList();
                    clearInterval(lobbyCloseInterval);
                }
            }, 1000);
        }
    }

    const allowedSwapPriorities = [-9, 2.1, 6, 6.1, 7, 7.1, 8];

    function isValidSwapRequest(lobby, priority, swap) {
        if (!isNightOrDusk(lobby) || !allowedSwapPriorities.includes(priority) || !Array.isArray(swap)) {
            return false;
        }
        const swapNames = swap.map(swapItem => swapItem?.name);
        const hasDuplicateNames = new Set(swapNames).size !== swapNames.length;
        const allCardsExist = swapNames.every(name => lobby.cards.some(card => card.name === name));
        return swap.length >= 2 && !hasDuplicateNames && allCardsExist;
    }

    socket.on("add-swap", ({priority, swap}) => {
        const lobby = findLobbyBySocketId();
        if (lobby && isValidSwapRequest(lobby, priority, swap)) {
            lobby.pendingSwaps.push({
                priority: priority,
                swap: swap
            });
        }
    });

    socket.on("reconnect-player", (savedId) => {
        const lobby = lobbies.find(lobby => lobby.cards.find(player => player.id === savedId));
        if (lobby) {
            const player = lobby.cards.find(player => player.id === savedId);
            if (player) {
                player.id = socket.id;
                leavingPlayerNames = leavingPlayerNames.filter(name => name !== player.name);
                if (lobby.state === "dusk") {
                    player.hasDoneDuskAction = true;
                }
                if (isNightOrDusk(lobby) && !player.hasDoneNightAction) {
                    const hasOpenMarkAction = MARK_GIVER_ROLES.includes(player.startingRole) && !player.hasClickedConfirm;
                    player.hasDoneNightAction = true;
                    player.hasClickedConfirm = true;
                    if (hasOpenMarkAction ||
                        player.roleChain[0] === "Oracle" && lobby.oracleAnswerType === "exchange" && player.roleChain.length === 1 ||
                        player.startingRole === "Copycat" || player.startingRole === "Doppelganger" || player.startingRole === "Alpha Wolf" && !player.hasDoneExtraWolfAction ||
                        player.startingRole === "Witch" && (player.witchHasViewedCard || player.didFirstPart) || player.startingRole === "Drunk" && !lobby.pendingSwaps.find(swap => swap.priority === 8) ||
                        !player.mayDoLateAction && allRoles.find(role => role.name === player.startingRole)?.nightOrder >= 9) {
                        player.hasDoneNightAction = false;
                        player.hasClickedConfirm = false;

                        if (player.startingRole === "Witch" && player.witchHasViewedCard) {
                            player.didFirstPart = true;
                        }
                    }
                }
                socket.join(lobby.id);
                emitLobbyUpdate(lobby);
            }
        }
    });

    socket.on("kick-player", async (targetId) => {
        const lobby = lobbies.find(lobby => lobby.cards.find(c => c.id === targetId));
        const isHost = lobby && getPlayers(lobby)[0]?.id === socket.id;

        if (lobby && isHost) {
            await handlePlayerLeave(targetId);
            const socketTarget = io.sockets.sockets.get(targetId);
            if (socketTarget) {
                socketTarget.emit("broadcast-message", "You were kicked from the lobby.");
            }
            lobby.cards = lobby.cards.filter(c => c.id !== targetId);
            emitLobbyUpdate(lobby);
        }
    });

    socket.on("change-discuss-time", (discussTime) => {
        const lobby = findLobbyBySocketId();
        const roundedDiscussTime = Math.round(Number(discussTime));
        if (lobby && Number.isFinite(roundedDiscussTime)) {
            lobby.discussTime = Math.min(600, Math.max(5, roundedDiscussTime));
            io.to(lobby.id).emit("update-select-roles-screen", lobby);
            emitToLobby(lobby);
        }
    });

    socket.on("skip-to-vote", () => {
        checkEveryoneHasSkippedToVote();
    });

    function checkEveryoneHasSkippedToVote() {
        const lobby = findLobbyBySocketId();
        if (lobby) {
            const players = getPlayers(lobby);
            const player = players.find(player => player.id === socket.id);
            if (player) {
                player.hasSkippedToVote = true;

                if (players.every(p => p.hasSkippedToVote)) {
                    lobby.remainingDiscussTime = 6;
                }
            }
        }
    }

    function sendMessage(playerSendMessage, message) {
        const lobby = findLobbyBySocketId();
        if (lobby) {
            const messageObject = {
                sender: !playerSendMessage ? "System" : lobby.cards.find(player => player.id === socket.id)?.name ?? "",
                message: message
            }
            lobby.messages.push(messageObject);
            recordDayMessage(lobby, messageObject);
            io.to(lobby.id).emit("receive-chat-message", messageObject);
            return messageObject;
        }
    }

    socket.on("send-chat-message", (message) => {
        if (findLobbyBySocketId()?.state === "voting") {
            return;
        }
        sendMessage(true, message);
    });

    socket.on("send-console-message", (message) => {
        sendMessage(false, message);
    });

    socket.on("perform-swap", ({priority, swap}) => {
        const lobby = findLobbyBySocketId();
        if (lobby && isValidSwapRequest(lobby, priority, swap)) {
            const cards = swap.map(swapItem => {
                const originalCard = lobby.cards.find(card => card.name === swapItem.name);
                return { ...originalCard };
            });
            const startingRole = lobby.cards.find(card => card.name === swap[0].name)?.roleChain?.[0];
            for (let i = 0; i < swap.length; i++) {
                const currentCard = lobby.cards.find(card => card.name === swap[i].name);
                currentCard.viewableStartingRole = cards[(i + 1) % cards.length].role;
                currentCard.viewableStartingTeam = cards[(i + 1) % cards.length].team;
                if (startingRole === "Oracle" && priority === -9) {
                    currentCard.viewableCopycatRole = cards[(i + 1) % cards.length].role;
                    currentCard.viewableCopycatTeam = cards[(i + 1) % cards.length].team;
                }
            }
            swapCards(lobby, swap);

            // set Alpha Wolf has swapped to true
            const player = getPlayer();
            if (swap[0].name === "middle-card4" && player?.startingRole === "Alpha Wolf") {
                player.hasDoneExtraWolfAction = true;
                updateLobby();
            }
        }
    });

    function swapCards(lobby, swap) {
        const cards = swap.map(swapItem => {
            const originalCard = lobby.cards.find(card => card.name === swapItem.name);
            return { ...originalCard };
        });
        for (let i = 0; i < swap.length; i++) {
            const currentCard = lobby.cards.find(card => card.name === swap[i].name);
            const nextCard = cards[(i + 1) % cards.length];

            currentCard.role = nextCard.role;
            currentCard.roleChain.push(currentCard.role);
            currentCard.team = nextCard.team;
            currentCard.mainAbility = nextCard.mainAbility;
        }
    }

    socket.on("turn-over-card", (name) => {
        getPlayer(name).isRevealed = true;
        updateLobby();
    });

    socket.on("has-clicked-confirm", ({selectedCards, oracleAnswer}) => {
        const lobby = findLobbyBySocketId();
        if (lobby && isNightOrDusk(lobby)) {
            const player = lobby.cards.find(player => player.id === socket.id);
            if (player.hasClickedConfirm) {
                return;
            }
            if (selectedCards) {
                for (const card of selectedCards) {
                    player.selectedCards.push(card);
                }
            }
            player.hasClickedConfirm = true;
            if (oracleAnswer) {
                submitOracleAnswer(oracleAnswer);
            }
            if (player.roleChain[0] === "Oracle") {
                if (ORACLE_ANSWER_TYPES_WITHOUT_ACTION.includes(lobby.oracleAnswerType)) {
                    player.hasDoneNightAction = true;
                } else if (lobby.oracleAnswerType === "exchange" ||
                    lobby.randomActions.find(action => action.role === "Oracle").action.includes("Would you like to view")) {
                    player.hasClickedConfirm = false;
                }
            }
            if ((player.startingRole === "Alpha Wolf" || player.startingRole === "Mystic Wolf") && !player.hasMetWerewolves) {
                player.hasClickedConfirm = false;
            }
            if (player.startingRole === "Paranormal Investigator") {
                player.team = player.selectedCards.at(-1).viewableStartingTeam;
                if (player.selectedCards.at(-1).viewableStartingRole === "Copycat" || player.selectedCards.at(-1).viewableStartingRole === "Doppelganger") {
                    player.team = "Villager";
                }
                if (!player.didFirstPart) {
                    player.hasClickedConfirm = false;
                }
                if (player.team !== "Villager" && player.team !== "Werewolf") {
                    player.team = player.roleChain[0] + "-" + player.team;
                }
                if (player.team !== "Villager") {
                    player.mainAbility = player.selectedCards.at(-1).viewableStartingRole;
                }
            }
            if (player.startingRole === "Witch" && !player.didFirstPart) {
                player.witchHasViewedCard = true;
                player.hasClickedConfirm = false;
            }
            if (player.startingRole === "Copycat" || player.startingRole === "Doppelganger") {
                if (player.startingRole === "Copycat" && player.selectedCards.at(-1).role === "Mortician") {
                    lobby.randomActions.find(action => action.role === "Mortician").seenPlayers.push(player.name);
                }
                if (player.startingRole === "Doppelganger" && player.selectedCards.at(-1).role === "Mortician") {
                    lobby.randomActions.find(action => action.role === "Doppelganger-Mortician").seenPlayers.push(player.name);
                }
                player.team = player.selectedCards.at(-1).team;
                if (player.team !== "Villager" && player.team !== "Werewolf") {
                    player.team = player.startingRole + "-" + player.team;
                }
                player.startingRole = player.selectedCards.at(-1).role;
                player.mainAbility = player.startingRole;
                player.hasClickedConfirm = false;
            }
            updateLobby();
        }
    });

    function isTesting(lobby) {
        return lobby.cards.find(p => p.name === "Bread1") && lobby.cards.find(p => p.name === "Bread2") && lobby.cards.find(p => p.name === "Bread3");
    }

    socket.on("saw-wait-message", () => {
        getPlayer().sawWaitMessage = true;
        updateLobby();
    });

    socket.on("set-is-sentinelled", (name) => {
        getPlayer(name).isSentinelled = true;
        updateLobby();
    });

    socket.on("exchange-marks", (targetName) => {
        const lobby = findLobbyBySocketId();
        if (!lobby || lobby.state !== "dusk") {
            return;
        }
        const markGiver = lobby.cards.find(card => card.id === socket.id);
        const target = lobby.cards.find(card => card.name === targetName && !card.isMiddleCard);
        if (!MARK_GIVER_ROLES.includes(markGiver?.startingRole) || markGiver.hasClickedConfirm || !target) {
            return;
        }
        // Like pending swaps: the exchange runs when dusk ends, ordered by priority.
        // Order: Doppelganger-Instigator, Instigator, Assassin, Doppelganger-Assassin.
        // The Instigator copy acts immediately (before the original). The Assassin copy acts when called (after).
        const isCopy = markGiver.roleChain[0] !== markGiver.startingRole;
        const copyOffset = markGiver.startingRole === "Instigator" ? -0.01 : 0.01;
        lobby.pendingMarkExchanges.push({
            priority: getNightOrder(markGiver.startingRole) + (isCopy ? copyOffset : 0),
            mark: markGiver.startingRole,
            targetName: target.name
        });
        markGiver.selectedCards.push({
            name: target.name,
            role: target.role,
            team: target.team,
            viewableStartingRole: target.viewableStartingRole,
            viewableStartingTeam: target.viewableStartingTeam
        });
        markGiver.hasClickedConfirm = true;
        updateLobby();
    });

    function getPlayer(name = "") {
        const lobby = findLobbyBySocketId();
        if (lobby) {
            const player = lobby.cards.find(player => player.id === socket.id);
            const player1 = lobby.cards.find(player => player.name === name);
            if (player && !name) {
                return player;
            }
            if (player1 && name) {
                return player1;
            }
        }
        return {};
    }

    function updateLobby() {
        const lobby = findLobbyBySocketId();
        if (lobby) {
            emitToLobby(lobby);
        }
    }

    socket.on("confirm-seen-random-action", () => {
        const lobby = findLobbyBySocketId();
        if (lobby) {
            const player = lobby.cards.find(player => player.id === socket.id);
            if (player) {
                for (const action of lobby.randomActions) {
                    if (!action.seenPlayers.includes(player.name)) {
                        action.seenPlayers.push(player.name);
                        updateLobby();
                        return;
                    }
                    if (action.seenAnswerPlayers && !action.seenAnswerPlayers.includes(player.name)) {
                        if (lobby.oracleAnswerRevealed) {
                            action.seenAnswerPlayers.push(player.name);
                            updateLobby();
                        }
                        return;
                    }
                }
                if (player.bumpedList.length > 0) {
                    player.bumpedList = [];
                    updateLobby();
                }
            }
        }
    });

    function addRandomAction(roleName = "", nightOrder = 20, randomActions = [{text: "Nothing", amount: 2}]) {
        const lobby = findLobbyBySocketId();
        if (lobby.selectedRoles.find(role => role.name === roleName)) {
            const array = [];
            for (const randomAction of randomActions) {
                for (let i = 0; i < randomAction.amount; i++) {
                    array.push(randomAction.text);
                }
            }
            shuffle(array);
            lobby.randomActions.push({
                nightOrder: nightOrder,
                role: roleName,
                action: array[0],
                seenPlayers: roleName !== "Blob" ? [lobby.cards.find(card => card.role === roleName).name] : []
            });

            if (roleName !== "Oracle" && roleName !== "Blob" && lobby.selectedRoles.find(role => role.name === "Doppelganger")) {
                lobby.randomActions.push({
                    nightOrder: nightOrder + 0.01,
                    role: "Doppelganger-" + roleName,
                    action: array[1],
                    seenPlayers: []
                });
            }
        }
    }

    /**
     * Everyone sees the Oracle answer when all players have seen the question
     * and the Oracle has finished their action.
     * A disconnected Oracle counts as finished.
     * @param {object} lobby
     * @param {object[]} players
     * @returns {boolean}
     */
    function isOracleAnswerRevealable(lobby, players) {
        const oracleAction = lobby.randomActions.find(action => action.role === "Oracle");
        if (!oracleAction || !lobby.oracleAnswer) {
            return false;
        }
        if (!players.every(player => oracleAction.seenPlayers.includes(player.name))) {
            return false;
        }
        const oraclePlayer = players.find(player => player.roleChain[0] === "Oracle");
        return !oraclePlayer || oraclePlayer.hasDoneNightAction || oraclePlayer.id.includes("-disconnected");
    }

    function submitOracleAnswer(answer) {
        const lobby = findLobbyBySocketId();
        if (lobby) {
            const oracleAction = lobby.randomActions.find(action => action.role === "Oracle");
            if (oracleAction.action.includes("like to exchange")) {
                if (answer === "yes") {
                    setOracleAnswer(lobby, "exchange", "Yes -> The Oracle exchanged their card with one from the center.",
                        "Ok Oracle, go ahead and exchange your card with one from the center.");
                }
                if (answer === "no") {
                    setOracleAnswer(lobby, "keep", "No -> The Oracle kept their card.");
                }
            }
            if (oracleAction.action.includes("center card?")) {
                if (answer === "yes") {
                    const askedCard = oracleAction.action.split("the ")[1].split(" ")[0];
                    setOracleAnswer(lobby, "view", "Yes -> The Oracle viewed the " + askedCard + " center card.",
                        "Ok Oracle, you may view the " + askedCard + " center card.");
                }
                if (answer === "no") {
                    const randomOracleAnswer = shuffle([1, 2, 3])[0];
                    if (randomOracleAnswer === 1) {
                        setOracleAnswer(lobby, "view-none", "No -> The Oracle did not look at any center card.");
                    }
                    if (randomOracleAnswer === 2) {
                        setOracleAnswer(lobby, "view-other-one", "No -> The Oracle may view one of the other center cards.",
                            "You may look at one of the other center cards instead.");
                    }
                    if (randomOracleAnswer === 3) {
                        setOracleAnswer(lobby, "view-other-two", "No -> The Oracle may view the other two center cards instead.",
                            "You may look at two other center cards instead.");
                    }
                }
            }
        }
    }

    /**
     * Stores the Oracle answer.
     * The type drives the game logic. The answer text is public. The instruction is only for the Oracle.
     */
    function setOracleAnswer(lobby, type, answer, instruction = "") {
        lobby.oracleAnswerType = type;
        lobby.oracleInstruction = instruction;
        lobby.oracleAnswer = answer;
    }

    socket.on("thing-bump", ({thing, bumped}) => {
        const lobby = findLobbyBySocketId();
        if (lobby) {
            const thingPlayer = lobby.cards.find(p => p.name === thing.name);
            const bumpedPlayer = lobby.cards.find(p => p.name === bumped.name);
            bumpedPlayer.bumpedList.push(thingPlayer.name);
        }
    });
});

function setAllRoles(roles) {
    allRoles = roles;
}

server.listen(process.env.PORT || 3003,"0.0.0.0", async () => {
    console.log("Access game on https://bread-005.github.io/wherewolf-app/index.html");
    await connectDatabase();
    emitLobbyList();
});

export {setAllRoles};
