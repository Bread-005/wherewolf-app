import {allRoles, lobbies, myId, socket} from "./index.js";
import {getCurrentLobby} from "./lobby.js";
import {wakeUpMultiple} from "./roleActions.js";
import {setCardClickEvent, setMarkClickEvent} from "./CardClickEvent.js";
import {saveName, getSoundMuted, saveSoundMuted} from "./appStorage.js";

// Dusk roles that give out a mark. The mark is named like the role.
const MARK_GIVER_ROLES = ["Assassin", "Instigator"];
const MARK_TITLES = {Assassin: "the Assassin", Instigator: "the Traitor"};

function showToast(message) {
    const container = document.getElementById("toast-container");

    const toast = document.createElement("div");
    toast.className = "toast";

    toast.innerHTML = `
        <div>${message}</div>
        <div class="toast-progress progress-animation"></div>
    `;

    container.append(toast);

    setTimeout(() => {
        toast.style.animation = "slideIn 0.5s ease reverse forwards";
        setTimeout(() => toast.remove(), 500);
    }, 5000);
}

/**
 * Returns the horizontal spacing (in % of #game's width) to use between center cards,
 * matching the .center-card width set for the current viewport's media breakpoint.
 * A fixed step would overlap on narrow viewports once the card width exceeds the step's
 * pixel equivalent of #game's width (90vw).
 * @returns {number}
 */
function getCenterCardHorizontalStep() {
    const viewportWidth = window.innerWidth;
    if (viewportWidth <= 500) {
        return 21;
    }
    if (viewportWidth <= 600) {
        return 16;
    }
    if (viewportWidth <= 800) {
        return 15;
    }
    if (viewportWidth <= 1000) {
        return 14;
    }
    return 12;
}

function displayCards(lobby) {
    const players = lobby.cards.filter(card => !card.isMiddleCard);
    const centerCardsCount = lobby.cards.filter(card => card.isMiddleCard && card.name !== "middle-card4").length;
    const centerCardStep = getCenterCardHorizontalStep();
    const cardsContainer = document.getElementById("cards");
    cardsContainer.innerHTML = "";

    let centerCardIndex = 0;
    lobby.cards.forEach((card1) => {
        const card = document.createElement("div");
        card.id = "card" + card1.id;
        if (!card1.isMiddleCard) {
            card.textContent = card1.name;
            card.className = "player-card";
            if (card1.id === myId) {
                card.classList.add("you-card");
            }
        }

        if (card1.isMiddleCard) {
            card.className = "center-card";

            if (card1.name === "middle-card4") {
                card.style.top = "45%";
                card.style.left = "50%";
                card.style.transform = "translate(-50%, -50%) rotate(-90deg)";
            } else {
                const offsetFromCenter = (centerCardIndex - (centerCardsCount - 1) / 2) * centerCardStep;
                card.style.left = (50 + offsetFromCenter) + "%";
                card.style.transform = "translate(-50%, -50%)";
                centerCardIndex++;
            }
        }

        cardsContainer.append(card);
    });

    for (const player of players) {
        const readyBanner = document.createElement("div");
        readyBanner.id = "ready-banner" + player.id;
        readyBanner.className = "ready-banner";
        readyBanner.textContent = "Is Ready";

        const votedBanner = document.createElement("div");
        votedBanner.id = "voted-banner" + player.id;
        votedBanner.className = "voted-banner";
        votedBanner.textContent = "Voted";

        const deathOverlay = document.createElement("div");
        deathOverlay.id = "death-overlay" + player.id;
        deathOverlay.className = "death-overlay";

        document.getElementById("card" + player.id).append(votedBanner, deathOverlay, readyBanner);
        setupVotingClickEvent(document.getElementById("card" + player.id));
    }
    setupLookAtRole();

    const youIndex = players.findIndex(player => player.id === myId);
    const laterOthers = [];
    const others = [];
    for (let i = 0; i < players.length; i++) {
        if (i < youIndex) {
            laterOthers.push(players[i]);
        }
        if (i > youIndex) {
            others.push(players[i]);
        }
    }
    const otherPlayers = others.concat(laterOthers);

    const leftPlayers = [];
    const rightPlayers = [];

    for (let i = 0; i < otherPlayers.length; i++) {
        if (i < Math.ceil(otherPlayers.length / 2)) {
            leftPlayers.push(otherPlayers[i]);
        } else {
            rightPlayers.push(otherPlayers[i]);
        }
    }

    const centerY = 40;
    const verticalGap = 25;

    leftPlayers.reverse().forEach((player, index) => {
        const groupHeight = (leftPlayers.length - 1) * verticalGap;
        const startTop = centerY - (groupHeight / 2);
        document.getElementById("card" + player.id).style.left = "5%";
        document.getElementById("card" + player.id).style.top = (startTop + (index * verticalGap)) + "%";
    });

    rightPlayers.forEach((player, index) => {
        const groupHeight = (rightPlayers.length - 1) * verticalGap;
        const startTop = centerY - (groupHeight / 2);
        document.getElementById("card" + player.id).style.right = "5%";
        document.getElementById("card" + player.id).style.top = (startTop + (index * verticalGap)) + "%";
    });

    updateMarkTokens(lobby);

    // set night action events
    for (const card of lobby.cards) {
        setCardClickEvent(card.id);
    }
}

/**
 * True if a selected role has isDuskRole in roles.json (a role that works with marks).
 * @param {{name: string}[]} selectedRoles
 * @returns {boolean}
 */
function hasDuskRole(selectedRoles) {
    return selectedRoles.some(role => allRoles.find(role1 => role1.name === role.name)?.isDuskRole === true);
}

/**
 * Shows a mark next to every player card as long as a role with a mark is selected.
 * Call it after the card positions are set. It rebuilds all marks, but no cards.
 * @param {object} lobby
 */
function updateMarkTokens(lobby) {
    document.querySelectorAll(".mark-token").forEach(markToken => markToken.remove());
    if (!lobby.hasDusk && !hasDuskRole(lobby.selectedRoles)) {
        return;
    }
    for (const player of lobby.cards.filter(card => !card.isMiddleCard)) {
        const card = getCardElement(player.id);
        if (!card) {
            continue;
        }
        if (player.id === myId) {
            addMarkToken(player.id, "mark-you");
        } else if (card.style.left) {
            addMarkToken(player.id, "mark-right");
        } else {
            addMarkToken(player.id, "mark-left");
        }
    }
}

/**
 * Adds a mark next to a player's card.
 * The mark is a sibling of the card, so card hover and card swaps do not affect it.
 * It copies the card's position, so call it after the card position is set.
 * @param {string} idPlayer
 * @param {"mark-left" | "mark-right" | "mark-you"} positionClass Side of the card the mark appears on.
 */
function addMarkToken(idPlayer, positionClass) {
    const card = getCardElement(idPlayer);
    const markToken = document.createElement("div");
    markToken.id = "mark" + idPlayer;
    markToken.className = "mark-token " + positionClass;
    markToken.style.top = card.style.top;
    markToken.style.left = card.style.left;
    markToken.style.right = card.style.right;
    document.getElementById("cards").append(markToken);
    setMarkClickEvent(idPlayer);
}

function getMarkElement(idPlayer) {
    return document.getElementById("mark" + idPlayer);
}

/**
 * Shows a mark face-up. An empty name turns it face-down again.
 * @param {string} idPlayer
 * @param {string} markName Mark name, e.g. "Clarity". Loads assets/marks/clarity_mark.png. Empty for the back.
 */
function setMarkFace(idPlayer, markName) {
    const markElement = getMarkElement(idPlayer);
    markElement.style.backgroundImage = markName ? `url("./assets/marks/${markName.toLowerCase()}_mark.png")` : "";
    markElement.classList.toggle("revealed", Boolean(markName));
}

function resetMarkCursors() {
    document.querySelectorAll(".mark-token").forEach(markElement => {
        markElement.style.cursor = "default";
    });
}

function clearMarkSelection() {
    document.querySelectorAll(".selected-mark").forEach(markElement => {
        markElement.classList.remove("selected-mark");
    });
}

/**
 * True if the player's current role gives a mark during dusk.
 * @param {object} player
 */
function isMarkGiver(player) {
    return MARK_GIVER_ROLES.includes(player.startingRole);
}

/**
 * Name of a mark as shown to players, e.g. "the Traitor".
 * @param {string} markName Mark name, e.g. "Instigator".
 */
function getMarkTitle(markName) {
    return MARK_TITLES[markName] ?? markName;
}

/**
 * Shows or hides the mark in the middle of the table.
 * @param {boolean} isVisible
 * @param {string} markName Mark to show, e.g. "Assassin". Ignored when hiding.
 */
function setCenterMarkVisible(isVisible, markName = "Assassin") {
    const centerMark = document.getElementById("center-mark");
    centerMark.style.display = isVisible ? "block" : "none";
    if (isVisible) {
        centerMark.style.backgroundImage = `url("./assets/marks/${markName.toLowerCase()}_mark.png")`;
    }
}

/**
 * Swaps the center mark with a player's mark. Only the two marks move, no cards.
 * @param {string} idTarget Id of the player whose mark is swapped.
 * @param {number} duration Animation time in ms.
 * @returns {Promise<void>} Resolves when the marks are back in their original place.
 */
function animateMarkSwap(idTarget, duration = 2000) {
    const centerMark = document.getElementById("center-mark");
    const targetMark = getMarkElement(idTarget);
    const centerRect = centerMark.getBoundingClientRect();
    const targetRect = targetMark.getBoundingClientRect();
    const deltaX = (targetRect.left + targetRect.width / 2) - (centerRect.left + centerRect.width / 2);
    const deltaY = (targetRect.top + targetRect.height / 2) - (centerRect.top + centerRect.height / 2);
    const centerTransform = window.getComputedStyle(centerMark).transform;
    const targetTransform = window.getComputedStyle(targetMark).transform;
    const baseCenterTransform = centerTransform !== "none" ? centerTransform : "";
    const baseTargetTransform = targetTransform !== "none" ? targetTransform : "";

    centerMark.style.transition = `transform ${duration}ms ease-in-out`;
    targetMark.style.transition = `transform ${duration}ms ease-in-out`;
    centerMark.style.transform = `translate(${deltaX}px, ${deltaY}px) ${baseCenterTransform}`;
    targetMark.style.transform = `translate(${-deltaX}px, ${-deltaY}px) ${baseTargetTransform}`;

    return new Promise((resolve) => {
        setTimeout(() => {
            centerMark.style.transition = "";
            targetMark.style.transition = "";
            centerMark.style.transform = "";
            targetMark.style.transform = "";
            resolve();
        }, duration);
    });
}

/**
 * Dusk, after all dusk actions are done: the player looks at their own mark.
 * @param {object} you The local player.
 */
function showMarkViewing(you) {
    const markElement = getMarkElement(myId);
    setCenterMarkVisible(false);
    resetMarkCursors();
    if (you.hasSeenMark) {
        document.getElementById("night-action-text").textContent = "Wait for the other players to look at their marks";
        return;
    }
    if (!markElement.classList.contains("revealed")) {
        document.getElementById("night-action-text").textContent = "Look at your mark, by clicking it";
        markElement.style.cursor = "pointer";
    }
}

function viewCard(card, as = card.role) {
    const img = document.createElement("img");
    img.src = "./assets/images/" + as.toLowerCase().replace(/ /g, "_") + ".png";
    img.style.width = "100%";
    img.style.height = "100%";
    img.style.position = "relative";

    if (getCardElement(card.id).querySelectorAll("img")[0]?.src !== img.src) {
        removeAllImg(card.id);
        getCardElement(card.id).append(img);
        getCardElement(card.id).style.cursor = "default";
    }
}

function setupButtonEvents() {
    document.getElementById("continue-button").addEventListener("click", () => {
        document.getElementById("continue-button").style.display = "none";
        if (getCurrentLobby().state === "dusk") {
            setMarkFace(myId, "");
            document.getElementById("night-action-text").textContent = "Wait for the other players to look at their marks";
            socket.emit("check-has-seen-mark");
            return;
        }
        getCardElement(myId).querySelectorAll("img").forEach(img => img.remove());
        document.getElementById("display-text").textContent = "Wait for the other players to look at their roles";
        socket.emit("check-has-seen-role");
    });
    document.getElementById("confirm-waiting-button").addEventListener("click", () => {
        document.getElementById("confirm-waiting-button").style.display = "none";
        socket.emit("saw-wait-message");
    });
    document.getElementById("do-nothing-button").addEventListener("click", () => {
        socket.emit("has-clicked-ok-or-do-nothing", false);
        resetNightActionTexts();
    });
    document.getElementById("ok-button").addEventListener("click", () => {
        const okButton = document.getElementById("ok-button");
        if (okButton.dataset.isDuskAction === "true") {
            delete okButton.dataset.isDuskAction;
            socket.emit("has-clicked-dusk-ok");
        } else {
            socket.emit("has-clicked-ok-or-do-nothing", true);
        }
        resetNightActionTexts();
    });
    document.getElementById("confirm-seen-button").addEventListener("click", () => {
        document.getElementById("confirm-seen-button").style.display = "none";
        socket.emit("confirm-seen-random-action");
    });
}

function resetNightActionTexts() {
    const lobby = getCurrentLobby();
    document.getElementById("confirm-button").style.display = "none";
    document.getElementById("ok-button").style.display = "none";
    document.getElementById("do-nothing-button").style.display = "none";
    document.getElementById("confirm-waiting-button").style.display = "none";
    document.getElementById("confirm-seen-button").style.display = "none";
    document.getElementById("night-action-text").textContent = "waiting until every player has done their night actions ...";

    for (const card of lobby.cards) {
        getCardElement(card.id).classList.remove("selected-card");
        removeAllImg(card.id);
        getCardElement(card.id).style.cursor = "default";
    }
    clearMarkSelection();
    resetMarkCursors();
    setCenterMarkVisible(false);
}

function getCardElement(id) {
    return document.getElementById("card" + id);
}

/**
 * Checks the rules every player name must follow, for creating and joining a lobby.
 * @param {string} name Raw value of the name input.
 * @returns {string|null} Error message, or null if the name is valid.
 */
function getNameError(name) {
    if (!name.trim()) {
        return "You have to enter a name";
    }
    if (name.length > 15) {
        return "Name may not be longer than 15 letters";
    }
    if (name.includes("middle-card")) {
        return "Your name may not contain 'middle-card'";
    }
    if (name.includes(":")) {
        return "Your name may not contain ':'";
    }
    if (name.trim().toLowerCase() === "system") {
        return "Your name may not be 'System'";
    }
    return null;
}

function createLobbyDisplay() {
    const lobbyDiv = document.getElementById("lobby");
    lobbyDiv.innerHTML = lobbies.length > 0
        ? `<div>Name</div><div>Players</div><div>State</div><div>Action</div>`
        : "";

    for (const lobby of lobbies) {
        const realPlayerCount = lobby.cards.filter(card => !card.isMiddleCard).length;

        const lobbyName = document.createElement("div");
        lobbyName.textContent = lobby.name || "Unbenannte Lobby";

        const playerCount = document.createElement("div");
        playerCount.textContent = realPlayerCount + " / 10";

        const state = document.createElement("div");
        state.textContent = lobby.state;

        const joinButton = document.createElement("button");
        joinButton.textContent = lobby.state === "waiting" || lobby.state === "select-roles" ? "Join" : "Spectate";
        joinButton.className = "join-lobby-button button-primary";

        joinButton.addEventListener("click", () => {
            if (joinButton.textContent === "Spectate") {
                showToast("Spectating is currently not available");
                return;
            }
            const nameInput = document.getElementById("enter-name-input").value;
            const nameError = getNameError(nameInput);
            if (nameError) {
                showToast(nameError);
                return;
            }
            if (lobby.cards.find(card => card.name === nameInput.trim())) {
                showToast("Name already exists in that Lobby");
                return;
            }
            if (lobby.cards.filter(card => !card.isMiddleCard).length >= 10) {
                showToast("There cannot be more than 10 players in one game!");
                return;
            }
            saveName(nameInput.trim());
            socket.emit("join-game", { name: nameInput.trim(), lobbyId: lobby.id });
        });
        lobbyDiv.append(lobbyName, playerCount, state, joinButton);
    }
}

function clearEverything() {
    const lobby = getCurrentLobby();
    if (lobby) {
        const players = lobby.cards.filter(card => !card.isMiddleCard);
        document.body.style.backgroundImage = `url("./assets/wherewolf_background_day.png")`;
        document.getElementById("cards").querySelectorAll("img").forEach(img => img.remove());
        if (isHost()) {
            document.getElementById("select-roles-button").style.display = "flex";
        }
        document.getElementById("display-text").textContent = "";
        document.getElementById("display-text-2").textContent = "";
        document.getElementById("display-text-3").textContent = "";
        document.getElementById("night-action-text").textContent = "";
        document.getElementById("continue-button").style.display = "none";
        document.getElementById("do-nothing-button").style.display = "none";
        document.getElementById("confirm-button").style.display = "none";
        document.getElementById("ok-button").style.display = "none";
        document.getElementById("confirm-waiting-button").style.display = "none";
        document.getElementById("confirm-seen-button").style.display = "none";
        for (const player of players) {
            document.getElementById("voted-banner" + player.id).style.display = "none";
            document.getElementById("death-overlay" + player.id).style.display = "none";
        }
        document.getElementById("role-show-stage-container").style.display = "none";
        document.querySelectorAll(".role-token").forEach(token => token.remove());
        document.getElementById("general-rules-list").querySelectorAll(".dynamic-rule").forEach(element => element.remove());
        document.getElementById("game-summary-button").style.display = "none";
        document.getElementById("what-i-learned-container").style.display = "none";
        document.getElementById("what-i-learned-panel").style.display = "none";
        document.getElementById("game-summary-overlay").style.display = "none";
        setCenterMarkVisible(false);
    }
}

function setupVotingClickEvent(card) {
    if (card.id !== "card" + myId) {
        card.addEventListener("click", () => {
            const lobby = getCurrentLobby();
            if (lobby.state !== "voting") { return; }
            if (card.style.cursor !== "pointer") {
                showToast("You have already voted!");
                return;
            }
            for (const card1 of lobby.cards) {
                if (card1.isMiddleCard) { continue; }

                getCardElement(card1.id).style.cursor = "default";
            }
            const votedPlayer = lobby.cards.find(p => p.id === card.id.replace("card", ""));
            socket.emit("set-has-voted", votedPlayer.name);
        });
    }
}

function animateCardSwap(cards, text = "", duration = 2000) {
    const lobby = getCurrentLobby();
    const you = lobby.cards.find(player => player.id === myId);

    const animationPromises = [];

    for (let i = 0; i < cards.length; i++) {
        const currentElement = getCardElement(cards[i].id);
        const nextElement = getCardElement(cards[(i + 1) % cards.length].id);

        if (!currentElement || !nextElement) { continue; }

        const rect1 = currentElement.getBoundingClientRect();
        const rect2 = nextElement.getBoundingClientRect();

        const style1 = window.getComputedStyle(currentElement);

        const transform1 = style1.transform !== "none" ? style1.transform : "";

        const deltaX = rect2.left - rect1.left;
        const deltaY = rect2.top - rect1.top;

        currentElement.style.transition = `transform ${duration}ms ease-in-out`;

        // move cards
        currentElement.style.transform = `translate(${deltaX}px, ${deltaY}px) ${transform1}`;

        const animationPromise = new Promise((resolve) => {
            setTimeout(() => {
                // reset styles after swap
                currentElement.style.transition = "";
                currentElement.style.transform = "";
                if (cards[i].name === "middle-card4") {
                    currentElement.style.transform = "translate(-50%, -50%) rotate(-90deg)";
                } else if (cards[i].isMiddleCard) {
                    // center cards are horizontally centered via an inline transform (see displayCards),
                    // which gets wiped by the reset above and must be reapplied.
                    currentElement.style.transform = "translate(-50%, -50%)";
                }
                currentElement.classList.remove("selected-card");

                resolve(cards[(i + 1) % cards.length]);
            }, duration);
        });

        animationPromises.push(animationPromise);
    }

    return Promise.all(animationPromises).then((results) => {
        const nextCard = results[0];

        document.getElementById("ok-button").style.display = "flex";
        document.getElementById("night-action-text").textContent = text;

        if (you.startingRole === "Robber" && nextCard) {
            viewCard(you, nextCard.role);
        }
        if (you.startingRole === "Alpha Wolf" && isDoppelganger(you)) {
            wakeUpMultiple("Werewolf");
        }
    });
}

function updateKickMenu(lobby) {
    const players = lobby.cards.filter(card => !card.isMiddleCard);

    document.getElementById("host-admin-area").style.display = "none";
    if (players.length > 1 && players[0].id === myId && lobby.state !== "voting-results") {
        document.getElementById("host-admin-area").style.display = "flex";
        document.getElementById("kick-list").innerHTML = "";

        for (const player of players) {
            if (player.id === myId) { continue; }

            const item = document.createElement("div");
            item.className = "kick-item";
            const span = document.createElement("span");
            span.textContent = player.name;
            const icon = document.createElement("i");
            icon.className = "fa-solid fa-circle-xmark kick-symbol";
            icon.addEventListener("click", () => {
                if (confirm("Do you really want to kick this player?")) {
                    socket.emit("kick-player", player.id);
                }
            });
            item.append(span, icon);
            document.getElementById("kick-list").append(item);
        }
    }
}

/**
 * Returns what everyone may see for a role. A role that came from "Any Random" stays hidden.
 */
function getPublicRole(role) {
    if (!role.isAnyRandom) {
        return role;
    }
    return allRoles.find(role1 => role1.name === "Any Random");
}

function openRolesDisplay(lobby) {
    const display = document.getElementById("roles-display");
    display.innerHTML = "";
    display.style.right = "0px";

    const title = document.createElement("p");
    title.id = "roles-display-title";
    title.textContent = "Selected Roles in Wake Up Order";

    display.append(title);

    if (lobby.selectedRoles.length === 0) {
        const emptyText = document.createElement("p");
        emptyText.id = "roles-display-empty";
        emptyText.textContent = "No roles selected yet";
        display.append(emptyText);
        return;
    }

    const roles = [];

    for (const role of lobby.selectedRoles) {
        const publicRole = getPublicRole(role);
        roles.push({
            name: publicRole.name,
            text: publicRole.text,
            nightOrder: role.isAnyRandom ? Infinity : allRoles.find(role1 => role1.name === role.name)?.nightOrder
        });
    }

    roles.sort((a, b) => a.nightOrder - b.nightOrder);

    for (const role of roles) {
        const container = document.createElement("div");
        container.className = "card";

        const img = document.createElement("img");
        img.src = "./assets/images/" + role.name.toLowerCase().replace(/ /g, "_") + ".png";
        img.alt = role.name;

        const ability = document.createElement("div");
        ability.className = "card-ability";
        ability.textContent = role.text;

        container.append(img, ability);
        display.append(container);
    }
}

function setupGeneralInfo(you, selectedRoles) {
    const list = document.getElementById("general-rules-list");

    const yourRoleDescription = document.createElement("li");
    const yourRole = allRoles.find(role => role.name === you.roleChain[0]);
    yourRoleDescription.innerHTML = `<b>Your Role: </b>` + yourRole.description;
    yourRoleDescription.className = "dynamic-rule";

    const text = document.createElement("li");
    text.innerHTML = `<b>How you win: </b>`;
    text.className = "dynamic-rule";

    if (yourRole.team === "Villager") {
        text.textContent += "During voting, if a werewolf dies, your team wins.";
    }
    if (yourRole.team === "Werewolf") {
        text.textContent += "During voting, if all werewolves survive";
        if (selectedRoles.find(role => role.name === "Tanner")) {
            text.textContent += " and the Tanner survives";
        }
        text.textContent += ", your team wins.";
    }
    if (yourRole.team === "Tanner") {
        if (yourRole.startingRole !== "Apprentice Tanner") {
            text.textContent += "During voting, if you die, you win.";
        } else {
            text.textContent += "During voting, if the Tanner dies, you win.";
        }
    }
    if (yourRole.team === "Mortician") {
        text.textContent += "During voting, if any of your neighbor dies, you win.";
    }
    if (yourRole.team === "Blob") {
        text.textContent += "During voting, if all specific players (announced by the website) survive, you win.";
    }
    if (yourRole.team === "Sly Fox") {
        text.textContent += "During voting, if you receive 0 votes, you win.";
    }
    if (selectedRoles.find(role => role.name === "Sly Fox") && yourRole.team !== "Sly Fox") {
        text.textContent += " If the Sly Fox receives 0 votes, you lose.";
    }

    list.append(yourRoleDescription, text);
}

function displaySentinelShieldToken(players) {
    for (const player of players) {
        if (player.isSentinelled && getCardElement(player.id).querySelectorAll(".shield-token").length === 0) {
            const shieldToken = document.createElement("img");
            shieldToken.src = "./assets/tokens/shield.png";
            shieldToken.className = "shield-token";

            getCardElement(player.id).append(shieldToken);
        }
    }
}

function isHost() {
    const lobby1 = getCurrentLobby();
    return !!(lobby1 && lobby1.cards.filter(card => !card.isMiddleCard)[0].id === myId);
}

function isDoppelganger(player) {
    return player.roleChain[0] === "Doppelganger" || player.roleChain[0] === "Copycat" && player.selectedCards[0]?.role === "Doppelganger";
}

function setupLookAtRole() {
    getCardElement(myId).addEventListener("click", () => {
        const lobby = getCurrentLobby();
        if (lobby && lobby.state === "look-at-role" && getCardElement(myId).style.cursor === "pointer") {
            const player = lobby.cards.find(card => card.id === myId);
            viewCard(player);
            document.getElementById("display-text-2").textContent = getRoleInfoText(player);
            document.getElementById("continue-button").style.display = "flex";
        }
    });
}

/**
 * Builds the team and description text for the starting role of a player.
 */
function getRoleInfoText(player) {
    const role = allRoles.find(entry => entry.name === player.startingRole);
    if (!role) {
        return "";
    }
    return `${role.name} (Team: ${role.team}) - ${role.description}`;
}

function removeAllImg(id) {
    getCardElement(id).querySelectorAll("img").forEach(img => {
        if (img.className !== "shield-token") {
            img.remove();
        }
    });
}

function hasToSeeRandomActions(lobby, player, ignoreNightOrder = false) {
    for (const action of lobby.randomActions) {
        if (lobby.state === "dusk" && action.nightOrder >= 0) {
            continue;
        }
        if (!action.seenPlayers.includes(player.name) &&
            (ignoreNightOrder || action.nightOrder <= allRoles.find(role => role.name === player.startingRole).nightOrder)) {
            document.getElementById("night-action-text").textContent = action.role + " action: " + action.action;
            document.getElementById("confirm-seen-button").style.display = "flex";
            return true;
        }
    }
    return false;
}

function playerHasStartingRoleOf(player, startingRoles = []) {
    return startingRoles.find(role => role === player.startingRole);
}

let audioContext = null;
let isSoundMuted = getSoundMuted();

function isMuted() {
    return isSoundMuted;
}

function setMuted(isMutedNow) {
    isSoundMuted = isMutedNow;
    saveSoundMuted(isMutedNow);
}

/**
 * Plays soft bell pings made with the Web Audio API.
 * Does nothing if the browser blocks audio before a user interaction.
 * @param notes List of {frequency, delay} objects. Delay is in seconds.
 * @param volumeScale Multiplier for the base volume.
 */
function playBellNotes(notes, volumeScale = 1) {
    if (isSoundMuted) {
        return;
    }
    audioContext = audioContext || new AudioContext();
    audioContext.resume().catch(() => {});
    const noteDuration = 0.5;
    const attackDuration = 0.01;
    const partials = [{multiplier: 1, volume: 0.4}, {multiplier: 2.76, volume: 0.08}];
    for (const note of notes) {
        const start = audioContext.currentTime + note.delay;
        for (const partial of partials) {
            const gain = audioContext.createGain();
            gain.gain.setValueAtTime(0.001, start);
            gain.gain.linearRampToValueAtTime(partial.volume * volumeScale, start + attackDuration);
            gain.gain.exponentialRampToValueAtTime(0.001, start + noteDuration);
            gain.connect(audioContext.destination);
            const oscillator = audioContext.createOscillator();
            oscillator.type = "sine";
            oscillator.frequency.value = note.frequency * partial.multiplier;
            oscillator.connect(gain);
            oscillator.start(start);
            oscillator.stop(start + noteDuration);
        }
    }
}

function playBlink() {
    playBellNotes([{frequency: 988, delay: 0}, {frequency: 1319, delay: 0.15}]);
}

/** Calm, falling two-note hint. */
function playOneMinuteWarning() {
    playBellNotes([{frequency: 659, delay: 0}, {frequency: 523, delay: 0.25}]);
}

/** Urgent, rising triple ping. */
function playThirtySecondWarning() {
    playBellNotes([
        {frequency: 1047, delay: 0},
        {frequency: 1047, delay: 0.15},
        {frequency: 1047, delay: 0.3}
    ], 1.3);
}

export {isMuted, setMuted, playBlink, playOneMinuteWarning, playThirtySecondWarning, getRoleInfoText, showToast, getNameError,displayCards, viewCard, setupButtonEvents, getCardElement,
    resetNightActionTexts, createLobbyDisplay, clearEverything, animateCardSwap,
    updateKickMenu, openRolesDisplay, setupGeneralInfo, displaySentinelShieldToken, isDoppelganger, isHost,
    removeAllImg, hasToSeeRandomActions, playerHasStartingRoleOf, getPublicRole, getMarkElement, setMarkFace,
    resetMarkCursors, clearMarkSelection, setCenterMarkVisible, showMarkViewing, animateMarkSwap, updateMarkTokens,
    isMarkGiver, getMarkTitle};
