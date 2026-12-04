import {getMarkTitle} from "./functions.js";

const NO_ACTION_TEXT = "You did nothing.";

const CENTER_CARD_POSITIONS = {
    "middle-card1": "left",
    "middle-card2": "middle",
    "middle-card3": "right",
    "middle-card4": "sideways",
};

/**
 * @param {string} cardName e.g. "middle-card2" or a player name
 * @returns {string} e.g. "the middle center card" or the player name
 */
function formatCardName(cardName) {
    const position = CENTER_CARD_POSITIONS[cardName];
    return position ? `the ${position} center card` : cardName;
}

/**
 * @param {string[]} items
 * @returns {string} e.g. "A, B and C"
 */
function joinWithAnd(items) {
    if (items.length <= 1) {
        return items.join("");
    }
    return `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`;
}

function getRoleOfCard(selectedCard, cards) {
    return cards.find(card => card.name === selectedCard.name).role;
}

function formatViewedCards(selectedCards, cards) {
    const viewedCards = selectedCards.map(selected => `${formatCardName(selected.name)}: ${getRoleOfCard(selected, cards)}`);
    return joinWithAnd(viewedCards);
}

function isWolf(card) {
    return card.startingRole.toLowerCase().includes("wolf") && card.startingRole !== "Dream Wolf";
}

/**
 * Describes the Blob task from the player's point of view.
 * @param {string} randomAction Task text from the server.
 * @param {string} subject "yourself" or "themselves"
 * @param {string} possessive "your" or "their"
 * @returns {string} e.g. "keep yourself and the 2 players to your left alive"
 */
function describeBlobTask(randomAction, subject, possessive) {
    const neighbors = randomAction.match(/(\d+) players (on each side|to your left|to your right)/);
    if (!neighbors) {
        return `keep ${subject} alive`;
    }
    const [, amount, position] = neighbors;
    const playerWord = amount === "1" ? "player" : "players";
    return `keep ${subject} and the ${amount} ${playerWord} ${position.replace("your", possessive)} alive`;
}

function describeLook({selectedCards, cards}) {
    return `You looked at ${formatViewedCards(selectedCards, cards)}.`;
}

function describeFlip({selectedCards, cards}) {
    return `You flipped ${formatViewedCards(selectedCards, cards)}.`;
}

function describeCopycat({selectedCards, cards}) {
    return `You copied ${formatViewedCards(selectedCards.slice(0, 1), cards)}.`;
}

function describeRobber({selectedCards, cards}) {
    const target = selectedCards.at(-1);
    return `You swapped cards with ${target.name}. Your new role is ${getRoleOfCard(target, cards)}.`;
}

function describeDrunk({selectedCards}) {
    return `You swapped your card with ${formatCardName(selectedCards[0].name)}.`;
}

function describeTroublemaker({selectedCards}) {
    if (selectedCards.length < 2) {
        return NO_ACTION_TEXT;
    }
    return `You swapped the cards of ${selectedCards.at(-2).name} and ${selectedCards.at(-1).name}.`;
}

function describeWitch({selectedCards, cards}) {
    const viewedText = `You looked at ${formatViewedCards(selectedCards.slice(0, 1), cards)}.`;
    if (selectedCards.length < 2) {
        return `${viewedText} You did not give it to anybody.`;
    }
    return `${viewedText} You gave it to ${selectedCards.at(-1).name}.`;
}

function describeAlphaWolf({selectedCards, cards}) {
    const target = selectedCards.at(-1);
    const extraCardRole = cards.find(card => card.name === "middle-card4").role;
    return `You swapped ${target.name} with ${formatCardName("middle-card4")}. ${target.name} is now ${extraCardRole}.`;
}

function describeVillageIdiot({player, selectedCards, players}) {
    const myIndex = players.findIndex(candidate => candidate.name === player.name);
    const movedLeft = selectedCards.at(-1).name === players[(myIndex + 1) % players.length].name;
    return `You moved everyone else's card to the ${movedLeft ? "left" : "right"}.`;
}

function describeSentinel({selectedCards}) {
    return `You placed a shield token on ${selectedCards[0].name}.`;
}

function describeThing({selectedCards}) {
    return `You bumped ${selectedCards.at(-1).name}.`;
}

function describeMarkGiver(markTitle) {
    return ({selectedCards}) => `You gave the Mark of ${markTitle} to ${selectedCards[0].name}.`;
}

function describeInsomniac({player}) {
    return `You woke up as ${player.role}.`;
}

function describeMinion({lobby}) {
    const wolves = lobby.cards.filter(card => !card.isMiddleCard && card.startingRole.toLowerCase().includes("wolf"));
    if (wolves.length === 0) {
        return "You saw no Werewolves.";
    }
    return `You saw the Werewolves: ${joinWithAnd(wolves.map(wolf => wolf.name))}.`;
}

function describeSquire({cards}) {
    const wolves = cards.filter(card => !card.name.includes("middle-card") && card.beginningRole.toLowerCase().includes("wolf"));
    if (wolves.length === 0) {
        return "You saw no Werewolves.";
    }
    return `You saw the Werewolves: ${joinWithAnd(wolves.map(wolf => `${wolf.name}: ${wolf.role}`))}.`;
}

function describeBeholder({cards}) {
    const seers = cards.filter(card => !card.name.includes("middle-card") &&
        (card.beginningRole === "Seer" || card.beginningRole === "Apprentice Seer"));
    if (seers.length === 0) {
        return "You saw no Seer or Apprentice Seer.";
    }
    return `You saw ${joinWithAnd(seers.map(seer => `${seer.name}: ${seer.role}`))}.`;
}

function describeApprenticeTanner({lobby}) {
    const tanners = lobby.cards.filter(card => !card.isMiddleCard && card.startingRole === "Tanner");
    if (tanners.length === 0) {
        return "You saw no Tanner.";
    }
    return `You saw the Tanner: ${joinWithAnd(tanners.map(tanner => tanner.name))}.`;
}

function describeMortician({player, selectedCards, cards, lobby, isCopy}) {
    const randomActionRole = isCopy ? "Doppelganger-Mortician" : "Mortician";
    const randomAction = lobby.randomActions.find(action => action.role === randomActionRole).action;
    if (randomAction.includes("yourself")) {
        return `You looked at your own card: ${player.role}.`;
    }
    if (selectedCards.length === 0) {
        return NO_ACTION_TEXT;
    }
    return `You looked at ${formatViewedCards(selectedCards, cards)}.`;
}

// Roles that need a selection. Without one, the player did nothing.
const SELECTION_DESCRIPTIONS = {
    "Copycat": describeCopycat,
    "Sentinel": describeSentinel,
    "Instigator": describeMarkGiver("the Traitor"),
    "Assassin": describeMarkGiver("the Assassin"),
    "Alpha Wolf": describeAlphaWolf,
    "Mystic Wolf": describeLook,
    "Thing": describeThing,
    "Seer": describeLook,
    "Apprentice Seer": describeLook,
    "Paranormal Investigator": describeLook,
    "Robber": describeRobber,
    "Witch": describeWitch,
    "Troublemaker": describeTroublemaker,
    "Village Idiot": describeVillageIdiot,
    "Drunk": describeDrunk,
    "Revealer": describeFlip,
    "Exposer": describeFlip,
};

// Roles that learn something without selecting a card.
const PASSIVE_DESCRIPTIONS = {
    "Minion": describeMinion,
    "Apprentice Tanner": describeApprenticeTanner,
    "Insomniac": describeInsomniac,
    "Squire": describeSquire,
    "Beholder": describeBeholder,
    "Mortician": describeMortician,
};

function describeRole(roleName, details) {
    if (PASSIVE_DESCRIPTIONS[roleName]) {
        return PASSIVE_DESCRIPTIONS[roleName](details);
    }
    if (SELECTION_DESCRIPTIONS[roleName]) {
        return details.selectedCards.length > 0 ? SELECTION_DESCRIPTIONS[roleName](details) : NO_ACTION_TEXT;
    }
    return "";
}

/**
 * Splits off the copy step of a Doppelganger. The copied role acts with the cards that follow.
 * @returns {{introduction: string, effectiveRole: string, selectedCards: object[]}}
 */
function splitCopyStep({roleName, selectedCards, cards, hasOwnCopyEntry}) {
    if (roleName !== "Doppelganger") {
        return {introduction: "", effectiveRole: roleName, selectedCards};
    }
    if (selectedCards.length === 0) {
        return {introduction: NO_ACTION_TEXT, effectiveRole: "", selectedCards};
    }
    const copiedCard = selectedCards[0];
    const copiedStartRole = cards.find(card => card.name === copiedCard.name).startRole;
    // A Copycat became the Doppelganger when the Doppelganger was a center card, so read the role from the cards.
    const copiedRole = copiedStartRole === "Copycat" ? selectedCards[1].role : copiedStartRole;
    // Roles with their own copy entry are described there, not twice.
    const effectiveRole = hasOwnCopyEntry ? "" : copiedRole;
    if (copiedStartRole === "Copycat") {
        const centerCard = selectedCards[1];
        return {
            introduction: `You copied ${copiedCard.name}: Copycat. You became ${copiedRole} through ${formatCardName(centerCard.name)}.`,
            effectiveRole,
            selectedCards: selectedCards.slice(2),
        };
    }
    return {
        introduction: `You copied ${copiedCard.name}: ${copiedRole}.`,
        effectiveRole,
        selectedCards: selectedCards.slice(1),
    };
}

function describeWakeTogether({roleName, player, cards, lobby}) {
    const isMember = roleName === "Werewolf" ? isWolf : card => card.startingRole === roleName;
    const members = lobby.cards.filter(card => !card.isMiddleCard && isMember(card));
    const seenText = roleName === "Werewolf" ? describeSeenByWolves(lobby) : "";
    const lines = {};
    for (const member of members) {
        const otherNames = members.filter(other => other.name !== member.name).map(other => other.name);
        const lineText = otherNames.length > 0
            ? `You woke with ${joinWithAnd(otherNames)}.`
            : describeWakeAlone(roleName, player, cards);
        lines[member.name] = `${lineText}${seenText}`;
    }
    return lines;
}

function describeWakeAlone(roleName, player, cards) {
    const viewedCard = player.selectedCards[0];
    if (roleName === "Werewolf" && viewedCard?.name.includes("middle-card")) {
        return `You woke alone and looked at ${formatViewedCards([viewedCard], cards)}.`;
    }
    return "You woke alone.";
}

/**
 * Werewolves learn who the Cow and the Dream Wolf are, or that they are not in play as a player.
 * Same rule as the night screen: only for roles in the game.
 * @param {object} lobby
 * @returns {string} Text with a leading space, or empty if neither role is in the game.
 */
function describeSeenByWolves(lobby) {
    const players = lobby.cards.filter(card => !card.isMiddleCard);
    const sentences = [];
    for (const roleName of ["Cow", "Dream Wolf"]) {
        const holders = players.filter(player => player.startingRole === roleName);
        if (holders.length > 0) {
            sentences.push(...holders.map(holder => `${holder.name} is a ${roleName}.`));
        } else if (lobby.selectedRoles.some(role => role.name === roleName)) {
            sentences.push(`There is no ${roleName}.`);
        }
    }
    return sentences.length > 0 ? ` ${sentences.join(" ")}` : "";
}

/**
 * Describes what the players of one night entry learned. Texts never show more than the player saw.
 * Call it before the replay changes the cards for this entry.
 * @param {object} details roleName, player, selectedCards, cards, lobby, players, hasOwnCopyEntry, isCopy
 * @returns {Object<string, string>} Text per player name.
 */
function describeNightAction(details) {
    if (details.roleName === "Werewolf" || details.roleName === "Mason") {
        return describeWakeTogether(details);
    }
    const {introduction, effectiveRole, selectedCards} = splitCopyStep(details);
    const roleText = describeRole(effectiveRole, {...details, selectedCards});
    const text = [introduction, roleText].filter(Boolean).join(" ");
    const lines = {[details.player.name]: text};
    if (effectiveRole === "Thing" && selectedCards.length > 0) {
        lines[selectedCards.at(-1).name] = `${details.player.name} bumped you.`;
    }
    return lines;
}

/**
 * Describes what only the Oracle learned. Question and answer are public, see describeRandomActions.
 * @returns {Object<string, string>} Text for the Oracle, empty without a follow-up action.
 */
function describeOracle({oracle, answerType, cards}) {
    const selectedCards = oracle.selectedCards ?? [];
    let followUpText = "";
    if (answerType === "exchange" && selectedCards.length > 0) {
        followUpText = ` You swapped your card with ${formatCardName(selectedCards[0].name)}.`;
    }
    if (answerType.startsWith("view") && selectedCards.length > 0) {
        followUpText = ` You looked at ${formatViewedCards(selectedCards, cards)}.`;
    }
    return followUpText ? {[oracle.name]: followUpText.trim()} : {};
}

/**
 * Describes what every Cow learned about their neighbors.
 * A Doppelganger or Copycat that became the Cow is a Cow as well.
 * @param {object} lobby
 * @returns {Object<string, string>} Text per player name.
 */
function describeCows(lobby) {
    const players = lobby.cards.filter(card => !card.isMiddleCard);
    const lines = {};
    players.forEach((player, index) => {
        if (player.startingRole !== "Cow") {
            return;
        }
        const leftNeighbor = players[(index - 1 + players.length) % players.length];
        const rightNeighbor = players[(index + 1) % players.length];
        const hasWolfNeighbor = leftNeighbor.startingRole.toLowerCase().includes("wolf") ||
            rightNeighbor.startingRole.toLowerCase().includes("wolf");
        lines[player.name] = hasWolfNeighbor
            ? "You were tapped! At least one of your neighbors is a Werewolf."
            : "You were not tapped! Both your neighbors are not Werewolves.";
    });
    return lines;
}

/**
 * Random actions are shown to every player, so every player learned them.
 * @param {object} lobby
 * @returns {{nightOrder: number, text: string}[]}
 */
function describeRandomActions(lobby) {
    return lobby.randomActions.map(randomAction => {
        const actionText = randomAction.action.replaceAll("\n", " ");
        if (randomAction.role === "Oracle") {
            const answerText = lobby.oracleAnswer ? ` Answer: ${lobby.oracleAnswer}` : "";
            return {nightOrder: randomAction.nightOrder, text: `Oracle question: ${actionText}${answerText}`};
        }
        return {nightOrder: randomAction.nightOrder, text: `${randomAction.role} action: ${actionText}`};
    });
}

/**
 * @param {string} markName e.g. "Instigator"
 * @returns {string} e.g. "You looked at your mark: Mark of the Traitor."
 */
function describeMark(markName) {
    return `You looked at your mark: Mark of ${getMarkTitle(markName)}.`;
}

export {describeNightAction, describeOracle, describeBlobTask, describeMark, describeRandomActions, describeCows};
