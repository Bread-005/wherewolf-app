import {isHost} from "./functions.js";
import {allRoles, socket} from "./index.js";

function validateRoleSelection(lobby) {
    const warningContainer = document.getElementById("roles-warning-container");
    const tooltip = document.getElementById("roles-warning-tooltip");
    const errors = [];

    const counts = {};
    lobby.selectedRoles.forEach(role => { counts[role.name] = (counts[role.name] || 0) + 1; });

    if (!counts["Werewolf"] && !counts["Alpha Wolf"] && !counts["Mystic Wolf"] && !counts["Dream Wolf"] && !counts["Minion"] && !counts["Squire"]) {
        errors.push("• No evil roles selected!");
    }
    if (counts["Mason"] === 1) {
        errors.push("• A single Mason is useless. Usually, you play with two.");
    }
    if (counts["Insomniac"]) {
        if (!counts["Alpha Wolf"] && !counts["Robber"] && !counts["Witch"] && !counts["Troublemaker"]) {
            errors.push("• Insomniac is useless. There are no roles that swap players' cards.");
        }
    }
    if (counts["Bodyguard"] && lobby.cards.filter(card => !card.isMiddleCard).length < 5) {
        errors.push("• It is not advised to have a Bodyguard with less than 5 players.");
    }
    if (counts["Beholder"] && !counts["Seer"] && !counts["Apprentice Seer"]) {
        errors.push("• The Beholder does not do anything without any Seer.");
    }

    if (errors.length > 0 && lobby.selectedRoles.length === lobby.cards.filter(card => card.name !== "middle-card4").length && lobby.cards.filter(card => !card.isMiddleCard).length >= 3) {
        warningContainer.style.display = "flex";
        tooltip.innerHTML = errors.join("<br>");
    } else {
        warningContainer.style.display = "none";
    }
}

const DESCRIPTION_DELAY_MS = 500;
const TOOLTIP_MARGIN_PX = 10;
const MOBILE_QUERY = "(max-width: 700px), (hover: none)";
let descriptionTimeout;
let activeDescriptionCard = null;
let idSuggestedRole = null;
// Pending suggestions for the host. The first entry is shown in the modal.
let roleSuggestions = [];
// Kept here because "update-selected-roles" does not refresh the shared lobbies list.
let selectedRoles = [];

function isMobileView() {
    return window.matchMedia(MOBILE_QUERY).matches;
}

function toggleRoleDescription(roleCard, role) {
    if (activeDescriptionCard === roleCard) {
        hideRoleDescription();
    } else {
        showRoleDescription(roleCard, role);
    }
}

function showRoleDescription(roleCard, role) {
    activeDescriptionCard = roleCard;
    const tooltip = document.getElementById("role-description-tooltip");
    tooltip.textContent = "Description: " + (role.description || role.text);

    const cardRect = roleCard.getBoundingClientRect();
    const maxLeft = window.innerWidth - tooltip.offsetWidth - TOOLTIP_MARGIN_PX;
    const maxTop = window.innerHeight - tooltip.offsetHeight - TOOLTIP_MARGIN_PX;
    tooltip.style.left = Math.max(TOOLTIP_MARGIN_PX, Math.min(cardRect.left, maxLeft)) + "px";
    tooltip.style.top = Math.max(TOOLTIP_MARGIN_PX, Math.min(cardRect.bottom + TOOLTIP_MARGIN_PX, maxTop)) + "px";
    tooltip.classList.add("visible");
}

function hideRoleDescription() {
    clearTimeout(descriptionTimeout);
    activeDescriptionCard = null;
    document.getElementById("role-description-tooltip").classList.remove("visible");
}

function hideSuggestRolePopup() {
    document.getElementById("suggest-role-popup").classList.remove("visible");
    idSuggestedRole = null;
}

function showSuggestRolePopup(roleCard, role) {
    const popup = document.getElementById("suggest-role-popup");
    idSuggestedRole = role.id;
    document.getElementById("suggest-role-text").textContent =
        isRoleSelected(role) ? "Suggest to remove role?" : "Suggest role to host?";
    popup.classList.add("visible");

    const cardRect = roleCard.getBoundingClientRect();
    const rightLeft = cardRect.right + TOOLTIP_MARGIN_PX;
    const hasSpaceRight = rightLeft + popup.offsetWidth <= window.innerWidth - TOOLTIP_MARGIN_PX;
    const left = hasSpaceRight ? rightLeft : cardRect.left - popup.offsetWidth - TOOLTIP_MARGIN_PX;
    const maxTop = window.innerHeight - popup.offsetHeight - TOOLTIP_MARGIN_PX;
    popup.style.left = Math.max(TOOLTIP_MARGIN_PX, left) + "px";
    const centeredTop = cardRect.top + (cardRect.height - popup.offsetHeight) / 2;
    popup.style.top = Math.max(TOOLTIP_MARGIN_PX, Math.min(centeredTop, maxTop)) + "px";
}

// An add suggestion is outdated once the role is selected. A remove suggestion once it is not.
function isSuggestionValid(suggestion) {
    return isRoleSelected({id: suggestion.idRole}) === suggestion.isRemoval;
}

function renderRoleSuggestion() {
    const modal = document.getElementById("role-suggestion-modal");
    const suggestion = roleSuggestions[0];
    if (!suggestion) {
        modal.classList.remove("visible");
        return;
    }
    document.getElementById("role-suggestion-text").textContent =
        `${suggestion.senderName} wants to ${suggestion.isRemoval ? "remove" : "add"} ${suggestion.roleName}`;
    const image = document.getElementById("role-suggestion-image");
    image.src = "./assets/images/" + suggestion.roleName.toLowerCase().replace(/ /g, "_") + ".png";
    image.alt = suggestion.roleName;
    const acceptButton = document.getElementById("role-suggestion-accept");
    acceptButton.dataset.tooltip =
        `Accept ${suggestion.isRemoval ? "removing" : "adding"} ${suggestion.roleName}`;
    acceptButton.setAttribute("aria-label", acceptButton.dataset.tooltip);
    modal.classList.add("visible");
}

/**
 * Queues a role suggestion and shows it to the host.
 * @param {{idRole: number, roleName: string, senderName: string, isRemoval: boolean}} suggestion
 */
function addRoleSuggestion(suggestion) {
    if (!isHost() || !isSuggestionValid(suggestion)) {
        return;
    }
    roleSuggestions.push(suggestion);
    renderRoleSuggestion();
}

/**
 * Removes all pending suggestions and hides the modal.
 */
function clearRoleSuggestions() {
    roleSuggestions = [];
    renderRoleSuggestion();
}

function removeOutdatedRoleSuggestions() {
    roleSuggestions = roleSuggestions.filter(isSuggestionValid);
    renderRoleSuggestion();
}

function closeRoleSuggestion(isAccepted) {
    const suggestion = roleSuggestions.shift();
    const role = suggestion && allRoles.find(candidate => candidate.id === suggestion.idRole);
    if (isAccepted && role && isSuggestionValid(suggestion)) {
        socket.emit("request-update-selected-roles", role);
    }
    renderRoleSuggestion();
}

function isRoleSelected(role) {
    return selectedRoles.some(selected => selected.id === role.id);
}

function setupRoleSelection() {
    const rolesList = document.getElementById("roles-list");
    rolesList.innerHTML = "";
    rolesList.style.display = "grid";

    document.getElementById("suggest-role-button").addEventListener("click", () => {
        if (idSuggestedRole !== null) {
            socket.emit("suggest-role", {
                idRole: idSuggestedRole,
                isRemoval: isRoleSelected({id: idSuggestedRole})
            });
        }
        hideSuggestRolePopup();
    });

    document.getElementById("role-suggestion-accept").addEventListener("click", () => {
        closeRoleSuggestion(true);
    });

    document.getElementById("role-suggestion-decline").addEventListener("click", () => {
        closeRoleSuggestion(false);
    });

    document.getElementById("close-button").addEventListener("click", () => {
        socket.emit("update-state", "waiting");
    });

    for (const input of document.getElementById("edition-filters").querySelectorAll("input")) {
        input.addEventListener("click", () => {
            if (isHost()) {
                socket.emit("request-update-selected-editions", input.value);
            } else {
                input.checked = !input.checked;
            }
        });
    }

    const MIN_DISCUSS_TIME = 5;
    const MAX_DISCUSS_TIME = 600;

    function emitDiscussTime() {
        let discussTime = Number(document.getElementById("discuss-time-input").value) || 0;
        discussTime = Math.min(MAX_DISCUSS_TIME, Math.max(MIN_DISCUSS_TIME, Math.round(discussTime)));
        document.getElementById("discuss-time-input").value = discussTime;
        socket.emit("change-discuss-time", discussTime);
    }

    document.getElementById("discuss-time-save-button").addEventListener("click", emitDiscussTime);

    document.getElementById("discuss-time-input").addEventListener("keypress", (event) => {
        if (event.key === "Enter") {
            emitDiscussTime();
        }
    });

    for (const role of allRoles) {
        const roleCard = document.createElement("div");
        roleCard.className = "card";
        roleCard.style.border = "5px solid brown";
        roleCard.id = role.id + "-" + role.name + "-select-role";

        const img = document.createElement("img");
        img.src = "./assets/images/" + role.name.toLowerCase().replace(/ /g, "_") + ".png";
        img.alt = role.name;

        const ability = document.createElement("div");
        ability.className = "card-ability";
        ability.textContent = role.text;

        roleCard.append(img, ability);
        roleCard.style.display = role.edition === "base game" ? "flex" : "none";

        rolesList.append(roleCard);

        roleCard.addEventListener("click", () => {
            if (isHost()) {
                socket.emit("request-update-selected-roles", role);
            } else {
                const isSamePopupOpen = idSuggestedRole === role.id;
                hideSuggestRolePopup();
                if (!isSamePopupOpen) {
                    showSuggestRolePopup(roleCard, role);
                }
                if (isMobileView()) {
                    toggleRoleDescription(roleCard, role);
                }
            }
        });

        roleCard.addEventListener("mouseenter", () => {
            if (isMobileView()) {
                return;
            }
            clearTimeout(descriptionTimeout);
            descriptionTimeout = setTimeout(() => {
                showRoleDescription(roleCard, role);
            }, DESCRIPTION_DELAY_MS);
        });

        roleCard.addEventListener("mouseleave", () => {
            if (!isMobileView()) {
                hideRoleDescription();
            }
        });
    }
}

document.addEventListener("click", (event) => {
    if (isMobileView() && !event.target.closest("#roles-list")) {
        hideRoleDescription();
    }
    if (!event.target.closest("#roles-list .card") && !event.target.closest("#suggest-role-popup")) {
        hideSuggestRolePopup();
    }
});

function updateSelectedRoles(lobby) {
    selectedRoles = lobby.selectedRoles;
    hideSuggestRolePopup();
    removeOutdatedRoleSuggestions();
    document.getElementById("discuss-time-label").textContent = "Discussion Time: " + (lobby.discussTime || 300) + " secs";
    document.getElementById("discuss-time-input").value = lobby.discussTime || 300;

    const players = lobby.cards.filter(card => !card.isMiddleCard);

    for (const input of document.getElementById("edition-filters").querySelectorAll("input")) {
        input.checked = lobby.selectedEditions.includes(input.value);
    }

    for (const role of allRoles) {
        const roleCard = document.getElementById(role.id + "-" + role.name + "-select-role");
        roleCard.style.display = lobby.selectedEditions.includes(role.edition) || lobby.selectedRoles.find(role1 => role1.id === role.id && role1.randomlyAdded) ? "flex" : "none";
        if (roleCard) {
            if (lobby.selectedRoles.find(role => role.id.toString() === roleCard.id.split("-")[0])) {
                roleCard.style.border = "5px solid lightblue";
            } else {
                roleCard.style.border = "5px solid brown";
            }
        }
    }

    if (isHost()) {
        document.getElementById("select-roles-other-components").style.display = "flex";
        for (const roleCard of document.getElementById("roles-list").children) {
            roleCard.style.cursor = "pointer";
        }
    }

    document.getElementById("start-game-button").style.display = "none";
    if (lobby.selectedRoles.length === lobby.cards.filter(card => card.name !== "middle-card4").length && players.length >= 3) {
        document.getElementById("start-game-button").style.display = "flex";
    }
    validateRoleSelection(lobby);
    document.getElementById("role-count-display").textContent = lobby.selectedRoles.length + "/" + lobby.cards.filter(card => card.name !== "middle-card4").length + " Roles selected";
}

export {setupRoleSelection, updateSelectedRoles, addRoleSuggestion, clearRoleSuggestions};
