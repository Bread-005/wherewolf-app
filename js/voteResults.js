import {myId} from "./index.js";
import {getCurrentLobby} from "./lobby.js";
import {viewCard, getCardElement, getMarkElement, setMarkFace} from "./functions.js";

/**
 * Reveals all role cards and displays the vote result board.
 */
function showVoteResults() {
    document.getElementById("vote-result-display").style.display = "grid";

    const lobby = getCurrentLobby();
    const players = lobby.cards.filter(card => !card.isMiddleCard);

    showVoteResultBoard(lobby, players);

    for (const player of players) {
        getCardElement(player.id).style.background = "#f0f0f0";
    }
}

/**
 * Populates the vote result grid and sets up the role-stage toggle button.
 * @param {object} lobby
 * @param {object[]} players
 */
function showVoteResultBoard(lobby, players) {
    if (document.getElementById("vote-result-display").querySelectorAll(".dynamic-result").length === 0) {
        document.getElementById("collapse-vote-results-button").addEventListener("click", () => {
            document.getElementById("vote-result-display").classList.toggle("collapsed");
        });

        document.getElementById("show-starting-roles-button").addEventListener("click", () => {
            showStartingRoles(getCurrentLobby());
        });
        document.getElementById("show-ending-roles-button").addEventListener("click", () => {
            showEndingRoles(getCurrentLobby());
        });
    }

    document.getElementById("vote-result-display").querySelectorAll(".dynamic-result").forEach(element => element.remove());

    for (const player of players) {
        const name = document.createElement("div");
        name.textContent = player.name;
        name.className = "dynamic-result";
        const numberOfVotes = document.createElement("div");
        numberOfVotes.textContent = players.filter(p => p.vote === player.name).length;
        numberOfVotes.className = "dynamic-result";
        const voters = document.createElement("div");
        voters.textContent = players.filter(p => p.vote === player.name).map(p => p.name).join(", ");
        voters.className = "dynamic-result";

        document.getElementById("vote-result-display").append(name, numberOfVotes, voters);
    }

    document.getElementById("display-text").textContent = lobby.voteResultText;
    document.getElementById("display-text-2").textContent = (lobby.winningTeam !== "No-one" ? "Team " : "") + lobby.winningTeam + " wins";
    document.getElementById("display-text-3").textContent = "You lose";
    for (const team of lobby.winningTeam.split(" and ")) {
        if (team === players.find(p => p.id === myId).team) {
            document.getElementById("display-text-3").textContent = "You win";
        }
    }

    showEndingRoles(lobby);
}

function showEndingRoles(lobby) {
    for (const card of lobby.cards) {
        viewCard(card);
        if (getMarkElement(card.id)) {
            setMarkFace(card.id, card.markChain.at(-1));
        }
        if (card.dies) {
            document.getElementById("death-overlay" + card.id).style.display = "flex";
            getCardElement(card.id).style.filter = "grayscale(80%)";
        }
    }
    setActiveStage("show-ending-roles-button");
}

function showStartingRoles(lobby) {
    for (const card of lobby.cards) {
        viewCard(card, card.roleChain[0]);
        if (!card.isMiddleCard) {
            document.getElementById("death-overlay" + card.id).style.display = "none";
            getCardElement(card.id).style.filter = "";
        }
    }
    setActiveStage("show-starting-roles-button");
}

/**
 * Highlights the given stage button and clears the highlight on the other one.
 * @param {string} idActiveButton
 */
function setActiveStage(idActiveButton) {
    for (const button of document.querySelectorAll(".stage-segment")) {
        button.classList.toggle("active", button.id === idActiveButton);
    }
}

export {showVoteResults, showVoteResultBoard};
