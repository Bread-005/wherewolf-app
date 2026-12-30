import {
    showToast, getNameError, createLobbyDisplay, displayCards, setupButtonEvents,
    viewCard, resetNightActionTexts, clearEverything, getCardElement,
    updateKickMenu, openRolesDisplay, setupGeneralInfo, displaySentinelShieldToken, isHost, showMarkViewing,
    resetMarkCursors, setCenterMarkVisible, updateMarkTokens, getRoleInfoText, playBlink,
    playOneMinuteWarning, playThirtySecondWarning, isMuted, setMuted
} from "./functions.js";
import {showVoteResults, showVoteResultBoard} from "./voteResults.js";
import {setupTokens} from "./tokens.js";
import {sendMessage, receiveMessage, loadMessages, sendConsoleMessage, setupChatBoxInteractions} from "./chat.js";
import {confirmButtonAction, showRoleActions} from "./roleActions.js";
import {buildGameSummary, buildWhatILearnedPanel} from "./gameSummary.js";
import {setupRoleSelection, updateSelectedRoles, addRoleSuggestion, clearRoleSuggestions} from "./selectRoles.js";
import {getCurrentLobby, getMyPlayer} from "./lobby.js";
import {getSavedName, saveName} from "./appStorage.js";

let lobbies = [];
let myId = "";
let allRoles = [];
let previousLobbyState = null;
const socket = io("https://wherewolf-server-bhut.onrender.com", {
    transports: ["websocket"]
});

document.addEventListener("DOMContentLoaded", async () => {
    let lobby = {};
    allRoles = await fetch("https://wherewolf-server-bhut.onrender.com/roles.json").then(res => res.json());
    document.getElementById("lobby-page").style.display = "flex";
    document.getElementById("game").style.display = "none";
    document.getElementById("game-info-icon").style.display = "none";
    document.getElementById("enter-name-input").value = getSavedName();

    socket.on("connect", () => {
        document.getElementById("loading-screen").style.display = "none";
    });

    socket.on("init", (id) => {
        const savedId = sessionStorage.getItem("saved-id");
        myId = id;
        sessionStorage.setItem("saved-id", myId);
        if (savedId) {
            socket.emit("reconnect-player", savedId);
        }
    });

    document.getElementById("create-lobby-button").addEventListener("click", () => {
        const userName = document.getElementById("enter-name-input").value;
        const nameError = getNameError(userName);
        if (nameError) {
            showToast(nameError);
            return;
        }
        saveName(userName.trim());
        socket.emit("create-lobby", userName.trim());
    });

    document.getElementById("open-kick-menu-button").addEventListener("click", () => {
        document.getElementById("kick-menu-overlay").style.display = "flex";
    });

    document.addEventListener("click", (event) => {
        if (!document.getElementById("leave-confirm-popup").contains(event.target)) {
            document.getElementById("leave-confirm-popup").style.display = "none";
        }
        if (!document.getElementById("kick-menu-content").contains(event.target) &&
            document.getElementById("open-kick-menu-button") !== event.target) {
            document.getElementById("kick-menu-overlay").style.display = "none";
        }
        if (document.getElementById("show-roles-button") !== event.target) {
            document.getElementById("roles-display").style.right = "-350px";
        }
    });

    document.getElementById("select-roles-button").addEventListener("click", () => {
        socket.emit("update-state", "select-roles");
    });

    function leaveGame() {
        document.getElementById("leave-confirm-popup").style.display = "none";
        document.getElementById("lobby-page").style.display = "flex";
        document.getElementById("game").style.display = "none";
        document.body.style.backgroundImage = `url("./assets/wherewolf_background_day.png")`;
        socket.emit("leave");
        clearEverything();
        document.getElementById("chat-messages").innerHTML = "";
    }

    document.getElementById("leave-game-button").addEventListener("click", (event) => {
        event.stopPropagation();
        const states = ["waiting", "select-roles", "voting-results"];
        if (states.includes(getCurrentLobby().state)) {
            leaveGame();
            return;
        }
        const popup = document.getElementById("leave-confirm-popup");
        popup.style.display = popup.style.display === "flex" ? "none" : "flex";
    });

    document.getElementById("leave-confirm-yes").addEventListener("click", leaveGame);

    document.getElementById("leave-confirm-no").addEventListener("click", () => {
        document.getElementById("leave-confirm-popup").style.display = "none";
    });

    setupButtonEvents();

    document.getElementById("restart-game-button").addEventListener("click", () => {
        socket.emit("reset-lobby");
    });

    socket.on("update-lobbies", (serverLobbies) => {
        lobbies = serverLobbies;
        lobby = getCurrentLobby();
        if (!lobby) {
            document.getElementById("lobby-page").style.display = "flex";
            document.getElementById("game").style.display = "none";
            document.getElementById("game-info-icon").style.display = "none";
            document.body.style.backgroundImage = `url("./assets/wherewolf_background_day.png")`;
            createLobbyDisplay();
        }
        if (lobby) {
            document.getElementById("game").style.display = "flex";
            document.getElementById("lobby-page").style.display = "none";
            document.getElementById("game-info-icon").style.display = "block";
            const players = lobby.cards.filter(card => !card.isMiddleCard);
            const you = players.find(p => p.id === myId);
            document.body.style.backgroundImage = `url("./assets/wherewolf_background_day.png")`;
            document.getElementById("cards").style.display = "flex";
            document.getElementById("select-roles-button").style.display = "none";
            document.getElementById("select-roles-screen").style.display = "none";
            document.getElementById("restart-game-button").style.display = "none";
            document.getElementById("skip-to-vote-button").style.display = "none";
            document.getElementById("vote-result-display").style.display = "none";
            document.getElementById("vote-result-display").classList.remove("collapsed");
            document.getElementById("role-show-stage-container").style.display = "none";
            document.getElementById("chat-container").style.display = "flex";
            const isChatReadOnly = lobby.state === "voting";
            document.getElementById("chat-input").disabled = isChatReadOnly;
            document.getElementById("chat-input").placeholder = isChatReadOnly ? "Chat is closed" : "Type a message...";
            document.getElementById("send-chat-button").disabled = isChatReadOnly;
            document.getElementById("roles-warning-container").style.display = "none";
            document.getElementById("select-roles-other-components").style.display = "none";
            document.getElementById("display-text").style.color = "black";
            document.getElementById("night-action-text").style.color = "black";
            document.getElementById("tokens-container").style.display = "none";
            for (const card of lobby.cards) {
                if (!document.getElementById("card" + card.id)) {
                    displayCards(lobby);
                }
            }
            if (you.startingRole !== "Copycat") {
                displaySentinelShieldToken(players);
            }
            updateKickMenu(lobby);
            if (document.getElementById("roles-display").style.right === "0px") {
                openRolesDisplay(lobby);
            }
            if (document.getElementById("general-rules-list").querySelectorAll(".dynamic-rule").length === 0 && you.role) {
                setupGeneralInfo(you, lobby.selectedRoles);
            }
            document.getElementById("select-roles-button").style.top = "40%";
            document.getElementById("night-action-text").style.top = "30%";
            document.getElementById("game-buttons").style.top = "37.5%";
            if (lobby.selectedRoles.find(role => role.name === "Alpha Wolf")) {
                document.getElementById("select-roles-button").style.top = "22.5%";
                document.getElementById("night-action-text").style.top = "17.5%";
                document.getElementById("game-buttons").style.top = "25%";
            }

            if (lobby.state !== "select-roles") {
                clearRoleSuggestions();
            }
            if (lobby.state === "waiting") {
                displayCards(lobby);
                clearEverything();
                document.getElementById("show-roles-button").style.display = "flex";
            }
            if (lobby.state === "select-roles") {
                displayCards(lobby);
                getCardElement(myId).style.opacity = "0%";
                document.getElementById("select-roles-screen").style.display = "grid";
                document.getElementById("show-roles-button").style.display = "flex";
                document.getElementById("discuss-time-private").style.display = "none";
                document.getElementById("edition-filters").querySelectorAll("label").forEach(label => label.style.cursor = "default");
                if (isHost()) {
                    document.getElementById("discuss-time-private").style.display = "flex";
                    document.getElementById("edition-filters").querySelectorAll("label").forEach(label => label.style.cursor = "pointer");
                }
                updateSelectedRoles(lobby);
            }
            if (lobby.state === "look-at-role") {
                if (previousLobbyState !== "look-at-role" && !you.hasSeenRole) {
                    playBlink();
                }
                displayCards(lobby);
                getCardElement(myId).style.opacity = "100%";
                document.getElementById("show-roles-button").style.display = "flex";
                if (!you.hasSeenRole) {
                    document.getElementById("display-text").textContent = "Look at your role, by clicking your card";
                } else {
                    document.getElementById("display-text").textContent = "Wait for the other players to look at their cards";
                    document.getElementById("display-text-2").textContent = getRoleInfoText(you);
                }
                getCardElement(myId).style.cursor = you.hasSeenRole ? "default" : "pointer";
                // displayCards rebuilds all cards, so restore the role the player is still reading.
                if (!you.hasSeenRole && document.getElementById("continue-button").style.display === "flex") {
                    viewCard(you);
                }
                document.getElementById("chat-container").style.display = "none";
                for (const player of players) {
                    if (player.hasSeenRole) {
                        document.getElementById("ready-banner" + player.id).style.display = "flex";
                    }
                }
            }
            if (lobby.state === "night" || lobby.state === "dusk") {
                for (const player of players) {
                    document.getElementById("ready-banner" + player.id).style.display = "none";
                }
                document.body.style.backgroundImage = `url("./assets/wherewolf_background_night.png")`;
                document.getElementById("display-text").textContent = lobby.displayText;
                document.getElementById("display-text-2").textContent = "";
                if (lobby.state === "dusk" && lobby.duskActionsDone) {
                    showMarkViewing(you);
                } else if (lobby.nightTimer > 2) {
                    showRoleActions();
                } else if (lobby.state === "night") {
                    resetMarkCursors();
                    setCenterMarkVisible(false);
                }
                document.getElementById("chat-container").style.display = "none";
                document.getElementById("display-text").style.color = "white";
                document.getElementById("night-action-text").style.color = "white";
            }
            if (lobby.state === "day" || lobby.state === "voting") {
                document.getElementById("what-i-learned-container").style.display = "flex";
            }
            if (lobby.state === "day") {
                document.getElementById("display-text").textContent = lobby.displayText;
                document.getElementById("night-action-text").textContent = "";
                document.getElementById("tokens-container").style.display = "flex";
                if (document.getElementById("tokens-container").children.length === 0 && document.body.querySelectorAll(".role-token").length === 0) {
                    setupTokens(lobby);
                }
                if (!you.hasSkippedToVote) {
                    document.getElementById("skip-to-vote-button").style.display = "flex";
                }
                for (const card of lobby.cards) {
                    if (card.isRevealed && getCardElement(card.id).querySelectorAll("img").length === 0) {
                        viewCard(card);
                    }
                }
            }
            if (lobby.state === "voting") {
                document.body.style.backgroundImage = `url("./assets/wherewolf_background_voting.png")`;
                document.querySelectorAll(".role-token").forEach(token => token.remove());
                if (!you.vote) {
                    document.getElementById("display-text").textContent = "Click on another player to vote for them.";
                } else {
                    document.getElementById("display-text").textContent = "You voted for " + you.vote;
                }
                for (const player of players) {
                    if (player.id !== myId) {
                        if (!you.vote) {
                            getCardElement(player.id).style.cursor = "pointer";
                        } else {
                            getCardElement(player.id).style.cursor = "default";
                            getCardElement(player.id).style.background = "gray";
                        }
                    }
                    if (player.vote) {
                        document.getElementById("voted-banner" + player.id).style.display = "flex";
                    }
                }
            }
            if (lobby.state === "voting-results") {
                document.getElementById("what-i-learned-container").style.display = "none";
                displayCards(lobby);
                document.getElementById("vote-result-display").style.display = "grid";
                document.getElementById("role-show-stage-container").style.display = "flex";
                if (players.filter(p => !p.id.includes("-disconnected"))[0].id === myId) {
                    document.getElementById("restart-game-button").style.display = "flex";
                }
                for (const player of players) {
                    document.getElementById("voted-banner" + player.id).style.display = "none";
                }
                showVoteResultBoard(lobby, players);
                buildGameSummary(lobby);
            }
            loadMessages(lobby);
        }
        previousLobbyState = lobby ? lobby.state : null;
    });

    socket.on("start-day", () => {
        resetNightActionTexts();
    });

    socket.on("time-warning", (remainingSeconds) => {
        if (remainingSeconds === 60) {
            playOneMinuteWarning();
        }
        if (remainingSeconds === 30) {
            playThirtySecondWarning();
        }
    });

    socket.on("everyone-voted", () => {
        showVoteResults();
    });

    socket.on("role-suggestion", addRoleSuggestion);

    socket.on("broadcast-message", (message) => {
        showToast(message);
    });

    document.getElementById("confirm-button").addEventListener("click", confirmButtonAction);

    document.getElementById("show-roles-button").addEventListener("click", () => {
        const lobby = getCurrentLobby();
        if (lobby) {
            if (document.getElementById("roles-display").style.right === "0px") {
                document.getElementById("roles-display").style.right = "-350px";
            } else {
                openRolesDisplay(lobby);
            }
        }
    });

    document.getElementById("skip-to-vote-button").addEventListener("click", () => {
        const lobby = getCurrentLobby();
        document.getElementById("skip-to-vote-button").style.display = "none";
        sendConsoleMessage(lobby.cards.find(p => p.id === myId).name + " has skipped to vote " + (lobby.cards.filter(p => p.hasSkippedToVote).length + 1) + "/" + (lobby.cards.filter(card => !card.isMiddleCard).length));
        socket.emit("skip-to-vote");
    });

    document.getElementById("send-chat-button").addEventListener("click", sendMessage);
    document.getElementById("chat-input").addEventListener("keypress", (event) => {
        if (event.key === "Enter") {
            sendMessage();
        }
    });

    socket.on("receive-chat-message", (data) => {
        receiveMessage(data);
    });

    const soundToggleIcon = document.getElementById("sound-toggle-icon");
    const updateSoundToggleIcon = () => {
        soundToggleIcon.classList.toggle("fa-volume-high", !isMuted());
        soundToggleIcon.classList.toggle("fa-volume-xmark", isMuted());
    };
    updateSoundToggleIcon();
    document.getElementById("sound-toggle").addEventListener("click", () => {
        setMuted(!isMuted());
        updateSoundToggleIcon();
    });

    document.getElementById("game-rules-icon").addEventListener("mouseover", () => {
        document.getElementById("game-rules-popup").style.display = "flex";
    });

    document.getElementById("game-rules-icon").addEventListener("mouseout", () => {
        document.getElementById("game-rules-popup").style.display = "none";
    });

    document.getElementById("how-to-play-icon").addEventListener("mouseover", () => {
        document.getElementById("how-to-play-text").style.display = "block";
    });

    document.getElementById("how-to-play-icon").addEventListener("mouseout", () => {
        document.getElementById("how-to-play-text").style.display = "none";
    });

    document.getElementById("game-summary-button").addEventListener("click", () => {
        document.getElementById("game-summary-overlay").style.display = "flex";
    });

    document.getElementById("what-i-learned-button").addEventListener("click", () => {
        const panel = document.getElementById("what-i-learned-panel");
        if (panel.style.display === "block") {
            panel.style.display = "none";
            return;
        }
        const lobby = getCurrentLobby();
        buildWhatILearnedPanel(lobby, getMyPlayer(lobby).name);
        panel.style.display = "block";
    });

    document.getElementById("close-summary").addEventListener("click", () => {
        document.getElementById("game-summary-overlay").style.display = "none";
    });

    document.addEventListener("keydown", (event) => {
        if (event.key === "Escape") {
            document.getElementById("game-summary-overlay").style.display = "none";
        }
    });

    document.getElementById("start-game-button").addEventListener("click", () => {
        socket.emit("start-game");
    });

    setupRoleSelection();
    setupChatBoxInteractions();

    socket.on("update-selected-roles", (lobby) => {
        lobbies = lobbies.map(existingLobby => existingLobby.id === lobby.id ? lobby : existingLobby);
        updateSelectedRoles(lobby);
        updateMarkTokens(lobby);
        if (document.getElementById("roles-display").style.right === "0px") {
            openRolesDisplay(lobby);
        }
    });

    document.getElementById("yes-button").addEventListener("click", () => {
        document.getElementById("yes-button").style.display = "none";
        document.getElementById("no-button").style.display = "none";
        socket.emit("has-clicked-confirm", {oracleAnswer: "yes"});
    });

    document.getElementById("no-button").addEventListener("click", () => {
        document.getElementById("yes-button").style.display = "none";
        document.getElementById("no-button").style.display = "none";
        socket.emit("has-clicked-confirm", {oracleAnswer: "no"});
    });
});

export {lobbies, myId, allRoles, socket};
