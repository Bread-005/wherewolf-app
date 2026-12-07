const ROLES_URL = "https://wherewolf-server-bhut.onrender.com/roles.json";
const PLACEHOLDER_TEXT = "No information available yet.";
const KNOWN_TEAM_CLASSES = {Villager: "", Werewolf: "team-werewolf", Tanner: "team-tanner",
    Mortician: "team-mortician",
    Blob: "team-blob",
    "Sly Fox": "team-sly-fox",
    Assassin: "team-assassin"
};

let visibleRoles = [];
let allWikiRoles = [];
let selectedRoleName = "";

document.addEventListener("DOMContentLoaded", async () => {
    const roles = await fetch(ROLES_URL).then((response) => response.json());
    allWikiRoles = removeDuplicateAndRandomRoles(roles);
    selectedRoleName = getRoleNameFromUrl() ?? allWikiRoles[0].name;

    document.getElementById("wiki-role-filter").addEventListener("input", renderRoleList);
    document.getElementById("wiki-role-sort").addEventListener("change", renderRoleList);

    renderRoleList();
    displayWikiRole(findRole(selectedRoleName) ?? allWikiRoles[0]);
});

function removeDuplicateAndRandomRoles(roles) {
    const seenNames = new Set();
    return roles.filter((role) => {
        if (role.name.toLowerCase().includes("random") || seenNames.has(role.name)) {
            return false;
        }
        seenNames.add(role.name);
        return true;
    });
}

function getRoleNameFromUrl() {
    const roleName = new URLSearchParams(window.location.search).get("role");
    return findRole(roleName) ? roleName : null;
}

function findRole(roleName) {
    return allWikiRoles.find((role) => role.name === roleName);
}

function getTeamClass(team) {
    return team in KNOWN_TEAM_CLASSES ? KNOWN_TEAM_CLASSES[team] : "team-other";
}

function getRoleImagePath(role) {
    return "./assets/images/" + role.name.toLowerCase().replace(/ /g, "_") + ".png";
}

function sortRoles(roles, sortMode) {
    const sortedRoles = [...roles];
    if (sortMode === "night-order") {
        return sortedRoles.sort((first, second) => first.nightOrder - second.nightOrder);
    }
    return sortedRoles.sort((first, second) => first.name.localeCompare(second.name));
}

function renderRoleList() {
    const filterText = document.getElementById("wiki-role-filter").value.trim().toLowerCase();
    const sortMode = document.getElementById("wiki-role-sort").value;
    const matchingRoles = allWikiRoles.filter((role) => role.name.toLowerCase().includes(filterText));
    visibleRoles = sortRoles(matchingRoles, sortMode);

    const list = document.getElementById("wiki-role-list");
    list.replaceChildren(...visibleRoles.map(createRoleItem));
}

function createRoleItem(role) {
    const item = document.createElement("button");
    item.className = "wiki-role-item " + getTeamClass(role.team);
    item.classList.toggle("selected", role.name === selectedRoleName);
    item.dataset.roleName = role.name;

    const image = document.createElement("img");
    image.src = getRoleImagePath(role);
    image.alt = "";

    const name = document.createElement("span");
    name.className = "wiki-role-item-name";
    name.textContent = role.name;

    const star = document.createElement("i");
    star.className = "fa-solid fa-star wiki-role-item-star";

    item.append(image, name, star);
    item.addEventListener("click", () => displayWikiRole(role));
    return item;
}

function setTextOrPlaceholder(elementId, text) {
    const element = document.getElementById(elementId);
    element.textContent = text || PLACEHOLDER_TEXT;
    element.classList.toggle("wiki-placeholder", !text);
}

function displayWikiRole(role) {
    selectedRoleName = role.name;
    history.replaceState(null, "", "?role=" + encodeURIComponent(role.name));

    for (const item of document.querySelectorAll(".wiki-role-item")) {
        item.classList.toggle("selected", item.dataset.roleName === role.name);
    }

    const container = document.getElementById("wiki-role-container");
    container.className = getTeamClass(role.team);

    document.getElementById("wiki-role-name").textContent = "Name: " + role.name;

    document.getElementById("wiki-role-team").textContent = "Team: " + role.team;

    const card = document.getElementById("wiki-role-card");
    card.src = getRoleImagePath(role);
    card.alt = role.name;

    setTextOrPlaceholder("wiki-role-description", role.description);
    displayFurtherDescription(role);
    displayNightActions(role);
    displaySpecialInteractions(role);
    displayExamples(role);
}

function displayFurtherDescription(role) {
    const list = document.getElementById("wiki-role-further-description");
    list.hidden = !role.furtherDescription?.length;
    renderTextList("wiki-role-further-description", role.furtherDescription, "");
}

function displayNightActions(role) {
    const hasNightAction = Boolean(role.nightAction);
    document.getElementById("wiki-role-night-action-text").textContent = role.nightAction || "none";
    document.getElementById("wiki-role-night-action-detailed").hidden = !hasNightAction;
    setTextOrPlaceholder("wiki-role-night-action-detailed-text", role.nightActionDetailed);
}

function renderTextList(listId, texts, placeholderText) {
    const hasTexts = texts?.length > 0;
    const items = (hasTexts ? texts : [placeholderText]).map((text) => {
        const item = document.createElement("li");
        item.textContent = text;
        item.classList.toggle("wiki-placeholder", !hasTexts);
        return item;
    });
    document.getElementById(listId).replaceChildren(...items);
}

function displaySpecialInteractions(role) {
    const section = document.getElementById("wiki-role-special-interactions");
    section.hidden = !role.specialInteractions?.length;
    renderTextList("wiki-role-special-interactions-list", role.specialInteractions, "");
}

function displayExamples(role) {
    renderTextList("wiki-role-examples", role.examples, PLACEHOLDER_TEXT);
}
