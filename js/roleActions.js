import {
    animateCardSwap, animateMarkSwap, clearMarkSelection, getCardElement, getMarkElement, hasToSeeRandomActions, isDoppelganger,
    getMarkTitle, isMarkGiver, playerHasStartingRoleOf, removeAllImg, resetMarkCursors, setCenterMarkVisible, viewCard
} from "./functions.js";
import {allRoles, myId, socket} from "./index.js";
import {getCurrentLobby} from "./lobby.js";

const SWAPPER_ROLES = ["Alpha Wolf", "Robber", "Witch", "Troublemaker", "Village Idiot", "Drunk"];

function isUnusedSwapper(player) {
    return !player.hasDoneNightAction && SWAPPER_ROLES.includes(player.startingRole);
}

const ROLES_TO_WAIT_FOR = {
    "Doppelganger": ["Sentinel"],
    "Assassin": ["Sentinel"],
    "Instigator": ["Sentinel"],
    "Werewolf": ["Copycat", "Doppelganger"],
    "Cow": ["Copycat", "Doppelganger"],
    "Alpha Wolf": ["Copycat", "Sentinel", "Doppelganger"],
    "Mystic Wolf": ["Copycat", "Sentinel", "Doppelganger", "Alpha Wolf"],
    "Minion": ["Copycat", "Doppelganger"],
    "Apprentice Tanner": ["Copycat", "Doppelganger"],
    "Mason": ["Copycat", "Doppelganger"],
    "Seer": ["Sentinel", "Doppelganger", "Alpha Wolf", "Thing"],
    "Apprentice Seer": ["Doppelganger", "Alpha Wolf", "Thing"],
    "Paranormal Investigator": ["Sentinel", "Doppelganger", "Alpha Wolf", "Thing"],
    "Robber": ["Sentinel", "Doppelganger", "Alpha Wolf", "Thing"],
    "Witch": ["Sentinel", "Doppelganger", "Alpha Wolf", "Thing"],
    "Troublemaker": ["Sentinel", "Thing"],
    "Village Idiot": ["Sentinel", "Thing"],
    "Drunk": ["Sentinel", "Thing"],
    "Insomniac": ["Sentinel", "Doppelganger", "Alpha Wolf", "Robber", "Witch", "Troublemaker", "Village Idiot", "Thing"],
    "Squire": ["Sentinel", "Doppelganger", "Alpha Wolf", "Robber", "Witch", "Troublemaker", "Village Idiot", "Thing"],
    "Beholder": ["Sentinel", "Doppelganger", "Alpha Wolf", "Robber", "Witch", "Troublemaker", "Village Idiot", "Thing"],
    "Revealer": ["Sentinel", "Doppelganger", "Alpha Wolf", "Robber", "Witch", "Troublemaker", "Village Idiot", "Drunk", "Thing"],
    "Exposer": ["Sentinel", "Doppelganger", "Alpha Wolf", "Robber", "Witch", "Troublemaker", "Village Idiot", "Drunk", "Thing"],
    "Mortician": ["Sentinel", "Doppelganger", "Alpha Wolf", "Robber", "Witch", "Troublemaker", "Village Idiot", "Drunk", "Thing"],
    "Thing": ["Sentinel", "Doppelganger"]
};
const EARLY_ROLES = ["Copycat", "Sentinel", "Doppelganger"];
// a Doppelganger acts right away with these roles, so he only waits for early roles
const INSTANT_DOPPELGANGER_ROLES = ["Seer", "Apprentice Seer", "Paranormal Investigator", "Robber", "Witch",
    "Troublemaker", "Village Idiot", "Drunk", "Alpha Wolf", "Mystic Wolf", "Thing"];

// the saw-wait flag is sent before the action, so early roles that are waited for
// only count as finished after their action
function hasFinishedWaiting(player, you, rolesToWaitFor, lobby) {
    const isAwaitedEarlyRole = EARLY_ROLES.includes(player.startingRole) &&
        rolesToWaitFor.includes(player.startingRole);
    if (isAwaitedEarlyRole && player.id !== you.id) {
        return player.hasDoneNightAction;
    }
    return player.hasDoneNightAction || player.hasClickedConfirm || player.sawWaitMessage ||
        lobby.state === "dusk" && player.hasDoneDuskAction;
}

function isInstantDoppelganger(player) {
    return isDoppelganger(player) && INSTANT_DOPPELGANGER_ROLES.includes(player.startingRole);
}

function getRolesToWaitFor(player) {
    const rolesToWaitFor = ROLES_TO_WAIT_FOR[player.startingRole] ?? [];
    if (isInstantDoppelganger(player)) {
        return rolesToWaitFor.filter(role => role === "Sentinel");
    }
    return rolesToWaitFor;
}

/**
 * A Copycat that has not copied yet may still become this role by copying it from the middle.
 * Then the role will act later, so others must keep waiting for it.
 */
function mayCopyFromCenter(roleName, rolesToWaitFor, players, centerCards) {
    return rolesToWaitFor.includes(roleName) &&
        players.some(otherPlayer => otherPlayer.startingRole === "Copycat") &&
        centerCards.some(card => card.startingRole === roleName);
}

function isAnyRoleStillActive(player, rolesToWaitFor, players, centerCards) {
    const isRoleOpen = players.some(otherPlayer =>
        rolesToWaitFor.includes(otherPlayer.startingRole) && !otherPlayer.hasDoneNightAction);
    const mayCopySentinel = mayCopyFromCenter("Sentinel", rolesToWaitFor, players, centerCards);
    const mayCopyDoppelganger = mayCopyFromCenter("Doppelganger", rolesToWaitFor, players, centerCards);
    // a Doppelganger swaps right away, so his swap is still open after he copied a swapper
    const hasOpenDoppelgangerSwap = rolesToWaitFor.includes("Doppelganger") &&
        players.some(otherPlayer => otherPlayer.id !== player.id && isDoppelganger(otherPlayer) &&
            isUnusedSwapper(otherPlayer));
    return isRoleOpen || mayCopySentinel || mayCopyDoppelganger || hasOpenDoppelgangerSwap;
}

function isWaitingForOtherRoles(player, players, centerCards, lobby) {
    const rolesToWaitFor = getRolesToWaitFor(player);
    const isAnyRoleSelected = lobby.selectedRoles.some(role => rolesToWaitFor.includes(role.name));
    if (!isAnyRoleSelected) {
        return false;
    }
    // an instant Doppelganger only waits for the Sentinel, not for the wait clicks of others
    const areOthersFinished = isInstantDoppelganger(player) ||
        players.every(otherPlayer => hasFinishedWaiting(otherPlayer, player, rolesToWaitFor, lobby));
    return !areOthersFinished || isAnyRoleStillActive(player, rolesToWaitFor, players, centerCards);
}

function makeCardsClickable(type, player, lobby, myIndex, players, yourRandomAction) {
    if (!player.hasClickedConfirm) {
        if (player.isSentinelled && (player.startingRole === "Robber" || player.startingRole === "Drunk")) {
            document.getElementById("night-action-text").textContent = "There is a shield token on your card. Therefore you cannot perform your night action.";
            document.getElementById("ok-button").style.display = "flex";
            return;
        }

        const cards = lobby.cards.filter(card => !card.isMiddleCard && type === "players" && card.id !== myId || card.isMiddleCard && type === "center");
        for (const card of cards) {
            if (!card.isSentinelled) {
                getCardElement(card.id).style.cursor = "pointer";
            }
        }
        if (player.startingRole === "Witch" && player.didFirstPart) {
            getCardElement(myId).style.cursor = "pointer";
        }

        if (player.roleChain[0] === "Oracle") {
            const oracleAction = lobby.randomActions.find(action => action.role === "Oracle").action;
            if (oracleAction.includes("center card?")) {
                for (const card of cards) {
                    if (lobby.oracleAnswerType === "view") {
                        if (card.name === "middle-card1" && !oracleAction.includes("left")) {
                            getCardElement(card.id).style.cursor = "default";
                        }
                        if (card.name === "middle-card2" && !oracleAction.includes("middle")) {
                            getCardElement(card.id).style.cursor = "default";
                        }
                        if (card.name === "middle-card3" && !oracleAction.includes("right")) {
                            getCardElement(card.id).style.cursor = "default";
                        }
                    }
                    if (lobby.oracleAnswerType === "view-other-one" || lobby.oracleAnswerType === "view-other-two") {
                        if (card.name === "middle-card1" && oracleAction.includes("left")) {
                            getCardElement(card.id).style.cursor = "default";
                        }
                        if (card.name === "middle-card2" && oracleAction.includes("middle")) {
                            getCardElement(card.id).style.cursor = "default";
                        }
                        if (card.name === "middle-card3" && oracleAction.includes("right")) {
                            getCardElement(card.id).style.cursor = "default";
                        }
                    }
                }
            }
        }

        const leftNeighbor = players[(myIndex + 1) % players.length];
        const rightNeighbor = players[(myIndex - 1 + players.length) % players.length];

        if (player.startingRole === "Village Idiot" || player.startingRole === "Thing") {
            for (const card of cards) {
                if (card.id !== leftNeighbor.id && card.id !== rightNeighbor.id) {
                    getCardElement(card.id).style.cursor = "default";
                }
            }
        }
        if (player.startingRole === "Mortician") {
            for (const card of cards) {
                if (yourRandomAction?.action.includes("left") && card.id !== leftNeighbor.id ||
                    yourRandomAction?.action.includes("right") && card.id !== rightNeighbor.id ||
                    (yourRandomAction?.action.includes("one") || yourRandomAction?.action.includes("both")) && card.id !== leftNeighbor.id && card.id !== rightNeighbor.id) {
                    getCardElement(card.id).style.cursor = "default";
                }
            }
        }
        if (document.getElementById("cards").querySelectorAll(".selected-card").length === 0) {
            document.getElementById("night-action-text").textContent = allRoles.find(role => role.name === player.startingRole).nightAction;
            if (player.roleChain[0] === "Oracle") {
                document.getElementById("night-action-text").textContent = lobby.oracleInstruction;
            }
            if (player.startingRole === "Paranormal Investigator" && player.didFirstPart) {
                document.getElementById("night-action-text").textContent = "Now you may view 1 more player's card.";
            }
            if (player.startingRole === "Witch" && player.didFirstPart) {
                document.getElementById("night-action-text").textContent = "You now must swap " + player.selectedCards.at(-1).name + " with any player.";
            }
            if (player.startingRole === "Mortician") {
                document.getElementById("night-action-text").textContent = lobby.randomActions.find(action => action.role === "Mortician").action;

                if (isDoppelganger(player)) {
                    document.getElementById("night-action-text").textContent = lobby.randomActions.find(action => action.role === "Doppelganger-Mortician").action;
                }
            }
            document.getElementById("do-nothing-button").style.display = "flex";
            if (player.roleChain[0] === "Oracle" && !lobby.randomActions.find(action => action.role === "Oracle").action.includes("Would you like to view")) {
                document.getElementById("do-nothing-button").style.display = "none";
            }
        }
    }
}

/**
 * A mark giver (Assassin, Instigator) sees their mark in the middle and can select any player's mark.
 */
function makeMarksClickable(player, players) {
    if (player.hasClickedConfirm) {
        return;
    }
    setCenterMarkVisible(true, player.startingRole);
    for (const target of players) {
        getMarkElement(target.id).style.cursor = "pointer";
    }
    if (document.querySelectorAll(".selected-mark").length === 0) {
        document.getElementById("night-action-text").textContent = allRoles.find(role => role.name === player.startingRole).nightAction;
    }
}

function wakeUpMultiple(roleName) {

    const lobby = getCurrentLobby();
    const players = lobby.cards.filter(card1 => !card1.isMiddleCard);

    const samePlayers = [];
    players.forEach(p => {
        if (p.startingRole === roleName || roleName === "Werewolf" && p.startingRole.toLowerCase().includes("wolf")) {
            samePlayers.push(p.name);
            if (getCardElement(p.id).querySelectorAll("img").length === 0 && p.id !== myId) {
                viewCard(p, roleName);
            }
        }
    });

    if (roleName === "Werewolf") {
        const hasSelectedCard = document.getElementById("cards").querySelectorAll(".selected-card").length > 0;
        if (!hasSelectedCard) {
            document.getElementById("night-action-text").textContent = "These are the werewolves: " + samePlayers.join(", ");
        }
        if (samePlayers.length === 1) {
            if (!hasSelectedCard) {
                document.getElementById("night-action-text").textContent += "\n Because you are the only werewolf, you may click one center card to view it.";
            }
            document.getElementById("do-nothing-button").style.display = "flex";
            lobby.cards.filter(c => c.isMiddleCard).forEach(c => getCardElement(c.id).style.cursor = "pointer");
        }
        if (samePlayers.length > 1) {
            document.getElementById("ok-button").style.display = "flex";
        }
        if (lobby.selectedRoles.find(role => role.name === "Cow" || role.name === "Dream Wolf") && !hasSelectedCard) {
            document.getElementById("night-action-text").style.top = "25%";
            if (lobby.selectedRoles.find(role => role.name === "Alpha Wolf")) {
                document.getElementById("night-action-text").style.top = "15%";
            }
            document.getElementById("night-action-text").textContent += "\n";
            for (const role of ["Cow", "Dream Wolf"]) {
                if (players.find(p => p.startingRole === role)) {
                    for (const player of players) {
                        if (player.startingRole === role) {
                            viewCard(player, role);
                            document.getElementById("night-action-text").textContent += player.name + " is a " + role + ". ";
                        }
                    }
                } else {
                    if (lobby.selectedRoles.find(r => r.name === role.name)) {
                        document.getElementById("night-action-text").textContent += "There is no " + role + ". ";
                    }
                }
            }
        }
    }
    if (roleName === "Mason") {
        document.getElementById("night-action-text").textContent = "These players are Masons: " + samePlayers.join(", ");
        document.getElementById("ok-button").style.display = "flex";
    }
}

function minionSeeWerewolves() {

    const lobby = getCurrentLobby();
    const players = lobby.cards.filter(card1 => !card1.isMiddleCard);

    const werewolfPlayers = [];

    for (const p of players) {
        if (p.startingRole.toLowerCase().includes("wolf")) {
            werewolfPlayers.push(p.name);
            viewCard(p, "Werewolf");
        }
    }
    document.getElementById("night-action-text").textContent = "These players are werewolves: " + werewolfPlayers.join(", ");
    if (werewolfPlayers.length === 0) {
        document.getElementById("night-action-text").textContent = "There are no werewolves";
    }
    document.getElementById("ok-button").style.display = "flex";
}

function apprenticeTannerSeesTanner() {
    const lobby = getCurrentLobby();
    const players = lobby.cards.filter(card1 => !card1.isMiddleCard);

    const tannerPlayers = [];

    for (const p of players) {
        if (p.startingRole === "Tanner") {
            tannerPlayers.push(p.name);
            viewCard(p, "Tanner");
        }
    }
    if (tannerPlayers.length === 0) {
        document.getElementById("night-action-text").textContent = "There is no Tanner";
    }
    if (tannerPlayers.length === 1) {
        document.getElementById("night-action-text").textContent = "The Tanner is: " + tannerPlayers[0];
    }
    if (tannerPlayers.length >= 2) {
        document.getElementById("night-action-text").textContent = "The Tanners are: " + tannerPlayers.join(", ");
    }
    document.getElementById("ok-button").style.display = "flex";
}

function countSelectedCards(lobby) {
    return lobby.cards.filter(card => getCardElement(card.id).classList.contains("selected-card")).length;
}

/**
 * Shows the Oracle's own UI: question with yes/no, then the answer and the follow-up action.
 */
function showOracleOwnActions(lobby, player, players, myIndex, oracleAction) {
    const hasSelectedCard = countSelectedCards(lobby) > 0;
    if (!lobby.oracleAnswer) {
        if (!hasSelectedCard) {
            document.getElementById("night-action-text").textContent = "Oracle: " + oracleAction.action;
        }
        document.getElementById("yes-button").style.display = "flex";
        document.getElementById("no-button").style.display = "flex";
        return;
    }
    document.getElementById("yes-button").style.display = "none";
    document.getElementById("no-button").style.display = "none";
    if (player.hasDoneNightAction) {
        document.getElementById("night-action-text").textContent = "Waiting for the other players ...";
        return;
    }
    if (!hasSelectedCard) {
        document.getElementById("night-action-text").textContent = lobby.oracleInstruction;
    }
    if (lobby.oracleInstruction) {
        makeCardsClickable("center", player, lobby, myIndex, players, oracleAction);
    }
}

/**
 * Runs the Oracle phase. It comes before every other night action.
 * 1. Everyone sees the question. Players confirm it. The Oracle answers and acts.
 * 2. Everyone sees question and answer and confirms again.
 * @returns {boolean} true while the Oracle phase blocks the rest of the night
 */
function showOraclePhase(lobby, player, players, myIndex) {
    const oracleAction = lobby.randomActions.find(randomAction => randomAction.role === "Oracle");
    if (!oracleAction) {
        return false;
    }
    const confirmSeenButton = document.getElementById("confirm-seen-button");
    const nightActionText = document.getElementById("night-action-text");

    if (lobby.oracleAnswerRevealed) {
        if (players.every(otherPlayer => oracleAction.seenAnswerPlayers.includes(otherPlayer.name))) {
            return false;
        }
        if (oracleAction.seenAnswerPlayers.includes(player.name)) {
            confirmSeenButton.style.display = "none";
            nightActionText.textContent = "Waiting for the other players ...";
            return true;
        }
        confirmSeenButton.style.display = "flex";
        nightActionText.textContent = "Oracle question: " + oracleAction.action + "\nAnswer: " + lobby.oracleAnswer;
        return true;
    }

    if (player.roleChain[0] === "Oracle") {
        showOracleOwnActions(lobby, player, players, myIndex, oracleAction);
        return true;
    }
    if (oracleAction.seenPlayers.includes(player.name)) {
        confirmSeenButton.style.display = "none";
        nightActionText.textContent = "Waiting for the Oracle ...";
        return true;
    }
    confirmSeenButton.style.display = "flex";
    nightActionText.textContent = "Oracle question: " + oracleAction.action;
    return true;
}

function showRoleActions() {
    const lobby = getCurrentLobby();
    if (!lobby) return;
    lobby.cards.forEach(card => getCardElement(card.id).style.cursor = "default");
    resetMarkCursors();
    if (!document.getElementById("center-mark").style.transition) {
        setCenterMarkVisible(false);
    }
    if (lobby.state !== "night" && lobby.state !== "dusk") return;
    const players = lobby.cards.filter(card => !card.isMiddleCard);
    const centerCards = lobby.cards.filter(card => card.isMiddleCard);
    const player = players.find(player => player.id === myId);
    if (!player) return;
    const myIndex = players.findIndex(p => p.id === myId);

    let yourRandomAction = lobby.randomActions.find(randomAction => randomAction.role === player.startingRole);

    if (showOraclePhase(lobby, player, players, myIndex)) {
        return;
    }

    document.getElementById("confirm-seen-button").style.display = "none";
    if (isDoppelganger(player)) {
        yourRandomAction = lobby.randomActions.find(randomAction => randomAction.role === "Doppelganger-" + player.startingRole);
    }
    if (player.hasDoneNightAction) {
        document.getElementById("ok-button").style.display = "none";
        document.getElementById("do-nothing-button").style.display = "none";
        document.getElementById("night-action-text").textContent = lobby.state === "dusk"
            ? "waiting for the dusk phase to end ..."
            : "waiting until every player has done their night actions ...";
        lobby.cards.forEach(card => removeAllImg(card.id));

        if (hasToSeeRandomActions(lobby, player, true)) {
            return;
        }
        if (player.bumpedList.length > 0) {
            document.getElementById("night-action-text").textContent = player.bumpedList.join(" and ") + " is the Thing!";
            document.getElementById("confirm-seen-button").style.display = "flex";
            return;
        }
        return;
    }
    if (document.getElementById("ok-button").style.display === "flex") return;
    if (lobby.state === "dusk" && allRoles.find(role => role.name === player.startingRole).nightOrder >= 0) {
        if (player.hasDoneDuskAction) {
            document.getElementById("night-action-text").textContent = "waiting for the dusk phase to end ...";
            return;
        }
        document.getElementById("night-action-text").textContent = "You do not have a dusk action.";
        document.getElementById("ok-button").dataset.isDuskAction = "true";
        document.getElementById("ok-button").style.display = "flex";
        return;
    }
    if (allRoles.find(role => role.name === player.startingRole).nightOrder > 100 ||
        lobby.state === "night" && isMarkGiver(player)) {
        document.getElementById("night-action-text").textContent = "You do not have a night action.";
        document.getElementById("ok-button").style.display = "flex";
    }
    if (document.getElementById("ok-button").style.display === "flex") return;
    if (document.getElementById("confirm-seen-button").style.display === "flex") return;
    if (lobby.cards.find(card => getCardElement(card.id).style.transition) ||
        document.getElementById("center-mark").style.transition) return;

    if (document.getElementById("do-nothing-button").style.display !== "flex" && document.getElementById("confirm-button").style.display !== "flex" &&
        document.getElementById("ok-button").style.display !== "flex") {
        document.getElementById("night-action-text").textContent = "waiting for some roles to perform their action before you ...";
    }

    if (hasToSeeRandomActions(lobby, player)) return;

    if (player.sawWaitMessage) {
        document.getElementById("confirm-waiting-button").style.display = "none";
        // show the bump before the player acts
        if (player.bumpedList.length > 0) {
            document.getElementById("night-action-text").textContent = player.bumpedList.join(" and ") + " is the Thing!";
            document.getElementById("confirm-seen-button").style.display = "flex";
            return;
        }
    }

    // roles that must wait for other roles may only act if everyone clicked a button or is done
    if (isWaitingForOtherRoles(player, players, centerCards, lobby)) {
        if (!player.sawWaitMessage) {
            document.getElementById("confirm-waiting-button").style.display = "flex";
        }
        return;
    }

    if (!player.sawWaitMessage) {
        socket.emit("saw-wait-message");
    }

    // show night actions (buttons, cards selections, etc.)

    if (player.startingRole === "Sentinel") {
        makeCardsClickable("players", player, lobby, myIndex, players, yourRandomAction);
    }

    if (isMarkGiver(player)) {
        makeMarksClickable(player, players);
        return;
    }

    if (isDoppelganger(player) && (player.startingRole === "Alpha Wolf" || player.startingRole === "Mystic Wolf") && !player.hasDoneExtraWolfAction) {
        makeCardsClickable("players", player, lobby, myIndex, players, yourRandomAction);
        if (player.startingRole === "Alpha Wolf") {
            document.getElementById("do-nothing-button").style.display = "none";
        }
        return;
    }

    if (player.startingRole.toLowerCase().includes("wolf") && !player.hasMetWerewolves) {
        wakeUpMultiple("Werewolf");
        return;
    }

    if (player.startingRole === "Cow") {
        document.getElementById("night-action-text").textContent = "You were not tapped! Both your neighbors are not Werewolves";

        if (players[(myIndex - 1 + players.length) % players.length].startingRole.toLowerCase().includes("wolf") ||
            players[(myIndex + 1 + players.length) % players.length].startingRole.toLowerCase().includes("wolf")) {
            document.getElementById("night-action-text").textContent = "You were tapped! At least one of your neighbors is a Werewolf";
        }
        document.getElementById("ok-button").style.display = "flex";
    }

    if (player.startingRole === "Minion") {
        minionSeeWerewolves();
    }
    if (player.startingRole === "Apprentice Tanner") {
        apprenticeTannerSeesTanner();
    }
    if (player.startingRole === "Mason") {
        wakeUpMultiple("Mason");
    }

    if (playerHasStartingRoleOf(player, ["Doppelganger", "Seer", "Paranormal Investigator", "Robber",
        "Troublemaker", "Village Idiot", "Revealer", "Thing"]) ||
        (player.startingRole === "Alpha Wolf" || player.startingRole === "Mystic Wolf") && !player.hasDoneExtraWolfAction ||
        player.startingRole === "Witch" && player.didFirstPart ||
        player.startingRole === "Mortician" && !yourRandomAction?.action.includes("yourself")) {
        makeCardsClickable("players", player, lobby, myIndex, players, yourRandomAction);
    }

    if (player.startingRole === "Copycat" || player.startingRole === "Seer" || player.startingRole === "Apprentice Seer" ||
        player.startingRole === "Witch" && !player.didFirstPart || player.startingRole === "Drunk" || player.startingRole === "Exposer") {
        makeCardsClickable("center", player, lobby, myIndex, players, yourRandomAction);
    }
    if (player.startingRole === "Insomniac") {
        if (player.isSentinelled) {
            document.getElementById("night-action-text").textContent = "There is a shield token on your card. Therefore you cannot perform your night action.";
            document.getElementById("ok-button").style.display = "flex";
            return;
        }
        document.getElementById("night-action-text").textContent = "You wake up to see your role. You see " + player.role;
        viewCard(player);
        document.getElementById("ok-button").style.display = "flex";
    }
    if (player.startingRole === "Squire") {
        const werewolves = players.filter(p => p.startingRole.toLowerCase().includes("wolf"));
        if (werewolves.length === 0) {
            document.getElementById("night-action-text").textContent = "You see no werewolves.";
        } else {
            const names = werewolves.map(p => p.name).join(", ");
            document.getElementById("night-action-text").textContent = "The werewolves are: " + names;
            for (const werewolf of werewolves) {
                viewCard(werewolf);
            }
        }
        document.getElementById("ok-button").style.display = "flex";
    }
    if (player.startingRole === "Beholder") {
        const seerPlayers = players.filter(p => p.startingRole === "Seer" || p.startingRole === "Apprentice Seer");
        if (seerPlayers.length === 0) {
            document.getElementById("night-action-text").textContent = "There is no Seer or Apprentice Seer in this game.";
        } else {
            const names = seerPlayers.map(p => p.name).join(", ");
            document.getElementById("night-action-text").textContent = "The Seer(s) are: " + names;
            for (const seerPlayer of seerPlayers) {
                viewCard(seerPlayer);
            }
        }
        document.getElementById("ok-button").style.display = "flex";
    }
    if (player.startingRole === "Mortician" && yourRandomAction?.action.includes("yourself")) {
        if (player.isSentinelled) {
            document.getElementById("night-action-text").textContent = "There is a shield token on your card. Therefore you cannot view your own card.";
            document.getElementById("ok-button").style.display = "flex";
            return;
        }
        viewCard(player);
        document.getElementById("night-action-text").textContent = "You look at your card and see " + player.role;
        document.getElementById("ok-button").style.display = "flex";
        return;
    }

    if (player.startingRole === "Copycat" || player.startingRole === "Doppelganger" ||
        player.startingRole === "Alpha Wolf" && player.hasMetWerewolves || player.startingRole === "Witch" && player.didFirstPart ||
        player.startingRole === "Drunk" && !player.isSentinelled) {
        document.getElementById("do-nothing-button").style.display = "none";
    }
}

function confirmButtonAction() {
    const lobby = getCurrentLobby();
    const players = lobby.cards.filter(card => !card.isMiddleCard);
    const player = players.find(player => player.id === myId);
    const selectedCards = lobby.cards.filter(c => getCardElement(c.id).classList.contains("selected-card"));

    lobby.cards.forEach(card => getCardElement(card.id).style.cursor = "default");
    document.getElementById("do-nothing-button").style.display = "none";
    document.getElementById("confirm-button").style.display = "none";

    if (isMarkGiver(player)) {
        const idTarget = document.querySelector(".selected-mark").id.replace("mark", "");
        const target = lobby.cards.find(card => card.id === idTarget);
        socket.emit("exchange-marks", target.name);
        clearMarkSelection();
        resetMarkCursors();
        animateMarkSwap(idTarget).then(() => {
            setCenterMarkVisible(false);
            document.getElementById("night-action-text").textContent = "You gave the Mark of " + getMarkTitle(player.startingRole) + " to " + target.name;
            document.getElementById("ok-button").style.display = "flex";
        });
        return;
    }

    if (player.roleChain[0] === "Oracle") {
        if (lobby.oracleAnswerType === "exchange") {
            socket.emit("perform-swap", {priority: -9, swap: [player, selectedCards[0]]});
            animateCardSwap([player, selectedCards[0]], "You swapped your card with " + selectedCards[0].name).then();
        }
        if (lobby.oracleAnswerType.startsWith("view")) {
            viewCard(selectedCards[0], selectedCards[0].viewableStartingRole);
            if (selectedCards.length > 1) {
                viewCard(selectedCards[1], selectedCards[1].viewableStartingRole);
            }
            document.getElementById("ok-button").style.display = "flex";
        }
    }

    if (player.startingRole === "Copycat") {
        viewCard(selectedCards[0], selectedCards[0].viewableCopycatRole);
        document.getElementById("night-action-text").textContent = "You look at " + selectedCards[0].name + "'s card and see " + selectedCards[0].roleChain[0];
        document.getElementById("ok-button").style.display = "flex";
    }

    if (player.startingRole === "Sentinel") {
        socket.emit("set-is-sentinelled", selectedCards[0].name);
        document.getElementById("night-action-text").textContent = "You placed a shield token on " + selectedCards[0].name + "'s card";
        document.getElementById("ok-button").style.display = "flex";
    }

    if (player.startingRole === "Doppelganger" || player.startingRole.toLowerCase().includes("wolf") && selectedCards[0].isMiddleCard ||
        player.startingRole === "Mystic Wolf" || player.startingRole === "Seer" || player.startingRole === "Apprentice Seer" ||
        player.startingRole === "Paranormal Investigator" || player.startingRole === "Witch" && !player.didFirstPart) {
        viewCard(selectedCards[0], selectedCards[0].viewableStartingRole);
        if (selectedCards.length > 1) {
            viewCard(selectedCards[1], selectedCards[1].viewableStartingRole);
        }
        document.getElementById("ok-button").style.display = "flex";
        if (player.startingRole === "Doppelganger" || player.startingRole === "Paranormal Investigator") {
            document.getElementById("night-action-text").textContent = "You look at " + selectedCards[0].name + "'s card and see " + selectedCards[0].role;
        }
    }
    const isInstantSwap = isDoppelganger(player) || player.startingRole === "Alpha Wolf";

    if (player.startingRole === "Alpha Wolf" && !selectedCards[0].isMiddleCard) {
        const wolfCard = lobby.cards.find(card => card.name === "middle-card4");
        socket.emit("perform-swap", {priority: 2.1, swap: [{name: wolfCard.name, role: wolfCard.role, team: wolfCard.team}, selectedCards[0]]});
        animateCardSwap([wolfCard, selectedCards[0]], "You swapped the center werewolf card with " + selectedCards[0].name).then();
    }

    if (player.startingRole === "Robber") {
        socket.emit(isInstantSwap ? "perform-swap" : "add-swap", {priority: 6, swap: [player, selectedCards[0]]});
        animateCardSwap([player, selectedCards[0]], "You swapped your card with " + selectedCards[0].name + "\nNow you are " + selectedCards[0].role).then();
    }
    if (player.startingRole === "Witch" && player.didFirstPart) {
        const centerSelected = lobby.cards.find(card => card.name === player.selectedCards.at(-1).name);
        socket.emit(isInstantSwap ? "perform-swap" : "add-swap", {priority: 6.1, swap: [centerSelected, selectedCards[0]]});
        animateCardSwap([centerSelected, selectedCards[0]], "You swapped " + centerSelected.name + " and " + selectedCards[0].name).then();
    }
    if (player.startingRole === "Troublemaker") {
        socket.emit(isInstantSwap ? "perform-swap" : "add-swap", {priority: 7, swap: selectedCards});
        animateCardSwap([selectedCards[0], selectedCards[1]], "You swapped " + selectedCards[0].name + " and " + selectedCards[1].name).then();
    }
    if (player.startingRole === "Village Idiot") {
        const otherPlayers = document.getElementById("night-action-text").textContent.includes("left") ? players.filter(p => p.id !== myId) : players.filter(p => p.id !== myId).toReversed();
        socket.emit(isInstantSwap ? "perform-swap" : "add-swap", {priority: 7.1, swap: otherPlayers.toReversed()});
        animateCardSwap(otherPlayers, "You moved everyone's card (except your own) to the " + (document.getElementById("night-action-text").textContent.includes("left") ? "left" : "right")).then();
    }
    if (player.startingRole === "Drunk") {
        socket.emit(isInstantSwap ? "perform-swap" : "add-swap", {priority: 8, swap: [player, selectedCards[0]]});
        animateCardSwap([player, selectedCards[0]], "You swapped your card with " + selectedCards[0].name).then();
    }
    if (player.startingRole === "Thing") {
        socket.emit("thing-bump", {thing: player, bumped: selectedCards[0]});
        document.getElementById("ok-button").style.display = "flex";
        document.getElementById("night-action-text").textContent = "You bumped " + selectedCards[0].name;
    }
    if (player.startingRole === "Revealer") {
        viewCard(selectedCards[0]);
        document.getElementById("ok-button").style.display = "flex";
        if (selectedCards[0].team === "Villager" || selectedCards[0].role === "Copycat" || selectedCards[0].role === "Doppelganger" ||
            selectedCards[0].role === "Paranormal_Investigator") {
            socket.emit("turn-over-card", selectedCards[0].name);
        }
    }
    if (player.startingRole === "Exposer") {
        viewCard(selectedCards[0]);
        document.getElementById("ok-button").style.display = "flex";
        socket.emit("turn-over-card", selectedCards[0].name);
    }
    if (player.startingRole === "Mortician") {
        viewCard(selectedCards[0]);
        if (selectedCards.length > 1) {
            viewCard(selectedCards[1]);
        }
        document.getElementById("ok-button").style.display = "flex";
    }

    socket.emit("has-clicked-confirm", {selectedCards: selectedCards.map(card => {
        return {
            name: card.name,
            role: player.startingRole === "Copycat" ? card.viewableCopycatRole : card.role,
            team: player.startingRole === "Copycat" ? card.viewableCopycatTeam : card.team,
            viewableStartingRole: card.viewableStartingRole,
            viewableStartingTeam: card.viewableStartingTeam
        }
    })} ?? {});
}

export {wakeUpMultiple, showRoleActions, confirmButtonAction};
