import {allRoles} from "./index.js";
import {describeNightAction, describeOracle, describeBlobTask, describeMark, describeRandomActions, describeCows} from "./learnedText.js";

const ROLES_WITH_OWN_COPY_ENTRY = ["Insomniac", "Minion", "Squire", "Beholder", "Apprentice Tanner", "Mortician", "Assassin"];

function findCopiedRole(doppelganger, cards) {
    const target = doppelganger.selectedCards[0];
    if (!target) {
        return undefined;
    }
    const copiedRole = cards.find(card => card.name === target.name).startRole;
    return copiedRole === "Copycat" ? doppelganger.selectedCards[1]?.role : copiedRole;
}

/**
 * Stores what each player learned in an entry, so "What I learned" can read it later.
 * @param {HTMLElement} itemDiv
 * @param {Object<string, string>} linesByPlayerName
 */
function setLearnedLines(itemDiv, linesByPlayerName) {
    itemDiv.dataset.lines = JSON.stringify(linesByPlayerName);
}

function createSummaryCard(name, roleName, isViewed = true, isMiddleCard = false) {
    const cardDiv = document.createElement("div");
    cardDiv.className = "summary-card";

    if (isViewed) {
        const img = document.createElement("img");
        const fileName = roleName.toLowerCase().replace(/ /g, "_");
        img.src = `./assets/images/${fileName}.png`;
        img.className = "summary-card-img";
        cardDiv.append(img);
    }
    if (!isMiddleCard) {
        const nameLabel = document.createElement("span");
        nameLabel.className = "summary-card-name";
        nameLabel.textContent = name;
        cardDiv.append(nameLabel);
    }
    return cardDiv;
}

/**
 * Builds the full game summary and shows the button for it.
 * @param {object} lobby
 */
function buildGameSummary(lobby) {
    document.getElementById("game-summary-button").style.display = "flex";

    const summaryList = document.getElementById("summary-list");
    summaryList.innerHTML = "";
    renderSummary(lobby, summaryList);
}

/**
 * Collects what the given player did and learned during the night, in the order it happened.
 * The mark comes after dusk and before the night.
 * @param {object} lobby
 * @param {string} playerName
 * @returns {string[]}
 */
function getWhatILearnedLines(lobby, playerName) {
    // The replay runs for all roles, because earlier swaps change what later roles see.
    const replayList = document.createElement("div");
    renderSummary(lobby, replayList);

    const personalEntries = [...replayList.children]
        .map(item => ({nightOrder: Number(item.dataset.nightOrder), text: JSON.parse(item.dataset.lines)[playerName]}))
        .filter(entry => entry.text);
    // The Cow has no entry in the replay, because it never changes a card.
    const cowText = describeCows(lobby)[playerName];
    if (cowText) {
        personalEntries.push({nightOrder: allRoles.find(role => role.name === "Cow").nightOrder, text: cowText});
    }
    // Public entries come first, so they stay before the personal result of the same role.
    const entries = [...describeRandomActions(lobby), ...personalEntries].sort((first, second) => first.nightOrder - second.nightOrder);

    const myCard = lobby.cards.find(card => card.name === playerName);
    if (myCard.markChain.length > 0) {
        const firstNightIndex = entries.findIndex(entry => entry.nightOrder >= 0);
        const markEntry = {nightOrder: 0, text: describeMark(myCard.markChain.at(-1))};
        entries.splice(firstNightIndex === -1 ? entries.length : firstNightIndex, 0, markEntry);
    }
    const startedAsText = `You started as ${myCard.roleChain[0]}.`;
    if (entries.length === 0) {
        return [startedAsText, "You had nothing to do and learned nothing during the night."];
    }
    return [startedAsText, ...entries.map(entry => entry.text)];
}

/**
 * Fills the "What I learned" panel for the given player.
 * @param {object} lobby
 * @param {string} playerName
 */
function buildWhatILearnedPanel(lobby, playerName) {
    const list = document.getElementById("what-i-learned-list");
    list.innerHTML = "";
    for (const line of getWhatILearnedLines(lobby, playerName)) {
        const listItem = document.createElement("li");
        listItem.textContent = line;
        list.append(listItem);
    }
}

function renderSummary(lobby, summaryList) {
    // The night order lets "What I learned" place the mark right after dusk.
    const appendItem = (item, role) => {
        item.dataset.nightOrder = role.nightOrder;
        summaryList.append(item);
    };

    const roles = [{nightOrder: 2, name: "Werewolf"}];
    for (const role of lobby.selectedRoles) {
        if (!roles.find(r => r.name === role.name)) {
            roles.push({
                nightOrder: allRoles.find(r => r.name === role.name)?.nightOrder,
                name: role.name,
            });
        }
    }
    roles.sort((a, b) => a.nightOrder - b.nightOrder);

    const players = lobby.cards.filter(card => !card.isMiddleCard);

    const cards = lobby.cards.map(card => {
        return {
            name: card.name,
            role: card.roleChain[0],
            // Copy, because the replay below removes entries from this array.
            selectedCards: card.selectedCards?.map(selected => ({...selected})),
            beginningRole: card.roleChain[0],
            doppelgangerCopy: "",
            startRole: card.roleChain[0]
        }
    });

    const doppelganger = cards.find(card => !card.name.includes("middle-card") && card.beginningRole === "Doppelganger");
    const copiedRole = doppelganger && findCopiedRole(doppelganger, cards);
    if (ROLES_WITH_OWN_COPY_ENTRY.includes(copiedRole)) {
        roles.push({
            nightOrder: allRoles.find(role => role.name === copiedRole).nightOrder,
            name: copiedRole,
            copier: doppelganger,
        });
        roles.sort((a, b) => a.nightOrder - b.nightOrder);
    }

    for (const role of roles) {
        const isCopy = Boolean(role.copier);
        const player = role.copier ?? cards.find(card => !card.name.includes("middle-card") && (card.beginningRole === role.name ||
            role.name === "Werewolf" && lobby.cards.find(card1 => card1.name === card.name && card1.startingRole.toLowerCase().includes("wolf") && card1.startingRole !== "Dream Wolf")));
        if (role.name === "Oracle") {
            const oracle = cards.find(card => card.beginningRole === "Oracle");
            const question = lobby.randomActions.find(action => action.role === "Oracle").action;
            appendItem(buildOracleItem(oracle, question, lobby.oracleAnswer, lobby.oracleAnswerType), role);
            continue;
        }
        if (!player) continue;
        if (role.name === "Blob") {
            appendItem(buildBlobItem(player, lobby.randomActions.find(action => action.role === "Blob").action), role);
            continue;
        }
        if (role.nightOrder > 100) continue;
        if (role.name === "Cow") continue;

        if (role.name === "Doppelganger" && player.startRole !== "Copycat") {
            player.doppelgangerCopy = cards.find(card => card.name === player.selectedCards[0].name).startRole;
        }

        const itemDiv = document.createElement("div");
        itemDiv.className = "summary-item";
        // Must run before the replay below changes cards and selections for this entry.
        setLearnedLines(itemDiv, describeNightAction({
            roleName: role.name,
            player,
            selectedCards: player.selectedCards,
            cards,
            lobby,
            players,
            hasOwnCopyEntry: ROLES_WITH_OWN_COPY_ENTRY.includes(copiedRole),
            isCopy,
        }));

        // build actionText
        const actionText = document.createElement("span");
        actionText.className = "summary-action-text";
        actionText.textContent = "selected";
        if (player.beginningRole === "Copycat" || player.beginningRole === "Doppelganger") {
            actionText.textContent = "copied";
        }
        if (player.beginningRole === "Sentinel") {
            actionText.textContent = "placed a shield token onto";
        }
        if (player.beginningRole === "Mystic Wolf" || player.beginningRole === "Seer" || player.beginningRole === "Apprentice Seer" ||
            player.beginningRole === "Paranormal Investigator" || player.beginningRole === "Revealer" || player.beginningRole === "Exposer" ||
            role.name === "Mortician") {
            actionText.textContent = "looked at";
        }
        if (player.beginningRole === "Robber" || player.beginningRole === "Drunk") {
            actionText.textContent = "swapped with";
        }
        if (player.beginningRole === "Alpha Wolf" || player.beginningRole === "Witch" || player.beginningRole === "Troublemaker") {
            actionText.textContent = "swapped";
        }
        if (player.beginningRole === "Thing") {
            actionText.textContent = "bumped";
        }
        if (role.name === "Assassin") {
            actionText.textContent = "gave the Mark of the Assassin to";
        }
        if (role.name === "Instigator") {
            actionText.textContent = "gave the Mark of the Traitor to";
        }
        if (player.selectedCards.length === 0) {
            actionText.textContent = "did nothing";
        }
        if (role.name === "Insomniac") {
            actionText.textContent = "woke up as";
        }

        itemDiv.append(createSummaryCard(player.name, player.startRole));
        if (isCopy) {
            itemDiv.append(createSummaryCard("", role.name));
        } else if (player.startRole !== player.beginningRole) {
            itemDiv.append(createSummaryCard("", player.beginningRole));
        }
        itemDiv.append(actionText);

        // build selectedCards
        const targetsContainer = document.createElement("div");
        targetsContainer.className = "summary-targets";

        // Doppelganger exception
        if (role.name === "Doppelganger") {
            targetsContainer.append(createSummaryCard(player.selectedCards[0].name, player.selectedCards[0].role));
            player.doppelgangerCopy = player.selectedCards[0].role;
            if (player.doppelgangerCopy === "Copycat") {
                player.doppelgangerCopy = player.selectedCards[1].role;
            }
            if (player.selectedCards.length > 1 && !["Mortician", "Assassin"].includes(player.doppelgangerCopy)) {
                const andText = document.createElement("span");
                andText.className = "summary-and-text";
                andText.textContent = "and then selected";
                targetsContainer.append(andText);
            }
            player.selectedCards.shift();
        }

        // Alpha Wolf exception
        if (role.name === "Alpha Wolf") {
            buildCenterCards(player.selectedCards, targetsContainer, true);
            const withText = document.createElement("span");
            withText.className = "summary-and-text";
            withText.textContent = "with";
            targetsContainer.append(withText);
        }

        if (role.name === "Werewolf" || role.name === "Mason") {
            const others = players.filter(p => (p.startingRole === role.name || role.name === "Werewolf" && p.startingRole.toLowerCase().includes("wolf") && p.startingRole !== "Dream Wolf") && p.name !== player.name);
            if (others.length === 0) {
                actionText.textContent = "woke alone";
                if (role.name === "Werewolf") {
                    targetsContainer.append(actionText);
                    if (player.selectedCards[0]?.name.includes("middle-card")) {
                        actionText.textContent = "woke alone and viewed";
                        buildCenterCards([player.selectedCards[0]], targetsContainer);
                    } else {
                        actionText.textContent = "woke alone and did nothing";
                    }
                }
            }
            if (others.length > 0) {
                actionText.textContent = "woke together";

                others.forEach((other) => {
                    const andText = document.createElement("span");
                    andText.className = "summary-and-text";
                    andText.textContent = "and";
                    itemDiv.append(andText);
                    itemDiv.append(createSummaryCard(other.name, other.roleChain[0]));
                });
                itemDiv.append(actionText);
            }
            if (role.name === "Werewolf") {
                const targetPlayers = cards.filter(p => !p.name.includes("middle-card") && (p.beginningRole === "Dream Wolf" || p.beginningRole === "Cow"));
                if (targetPlayers.length > 0) {
                    const andSawText = document.createElement("span");
                    andSawText.className = "summary-and-text";
                    andSawText.textContent = "and saw";
                    targetsContainer.append(andSawText);

                    targetPlayers.forEach((target, index) => {
                        targetsContainer.append(createSummaryCard(target.name, target.beginningRole));

                        if (index < targetPlayers.length - 1) {
                            const andText = document.createElement("span");
                            andText.className = "summary-and-text";
                            andText.textContent = "and";
                            targetsContainer.append(andText);
                        }
                    });
                }
            }
        }

        if (role.name === "Minion") {
            const werewolves = lobby.cards.filter(card => !card.isMiddleCard && card.startingRole.toLowerCase().includes("wolf"));
            actionText.textContent = "saw";
            if (werewolves.length === 0) {
                actionText.textContent += " no werewolves";
            }

            werewolves.forEach((werewolf, index) => {
                targetsContainer.append(createSummaryCard(werewolf.name, werewolf.roleChain[0]));

                if (index < werewolves.length - 1) {
                    const andText = document.createElement("span");
                    andText.className = "summary-and-text";
                    andText.textContent = "and";
                    targetsContainer.append(andText);
                }
            });
        }

        if (role.name === "Squire") {
            const werewolves = cards.filter(p => !p.name.includes("middle-card") && p.beginningRole.toLowerCase().includes("wolf"));
            actionText.textContent = "saw";
            if (werewolves.length === 0) {
                actionText.textContent += " no werewolves";
            }

            werewolves.forEach((werewolf, index) => {
                targetsContainer.append(createSummaryCard(werewolf.name, werewolf.role));

                if (index < werewolves.length - 1) {
                    const andText = document.createElement("span");
                    andText.className = "summary-and-text";
                    andText.textContent = "and";
                    targetsContainer.append(andText);
                }
            });
        }

        if (role.name === "Beholder") {
            const seerPlayers = cards.filter(p => !p.name.includes("middle-card") &&
                (p.beginningRole === "Seer" || p.beginningRole === "Apprentice Seer"));
            actionText.textContent = "saw";
            if (seerPlayers.length === 0) {
                actionText.textContent += " no Seer or Apprentice Seer";
            }

            seerPlayers.forEach((seerPlayer, index) => {
                targetsContainer.append(createSummaryCard(seerPlayer.name, seerPlayer.role));

                if (index < seerPlayers.length - 1) {
                    const andText = document.createElement("span");
                    andText.className = "summary-and-text";
                    andText.textContent = "and";
                    targetsContainer.append(andText);
                }
            });
        }

        if (role.name === "Apprentice Tanner") {
            const tannerPlayers = lobby.cards.filter(card => !card.isMiddleCard && card.startingRole === "Tanner");
            actionText.textContent = "saw";
            if (tannerPlayers.length === 0) {
                actionText.textContent += " no Tanner";
            }

            tannerPlayers.forEach((tannerPlayer, index) => {
                targetsContainer.append(createSummaryCard(tannerPlayer.name, tannerPlayer.roleChain[0]));

                if (index < tannerPlayers.length - 1) {
                    const andText = document.createElement("span");
                    andText.className = "summary-and-text";
                    andText.textContent = "and";
                    targetsContainer.append(andText);
                }
            });
        }

        if (player.selectedCards.length > 0) {
            const isDoppelgangerWithOwnEntry = role.name === "Doppelganger" && ["Mortician", "Assassin"].includes(player.doppelgangerCopy);
            if (role.name !== "Copycat" && role.name !== "Werewolf" && role.name !== "Village Idiot" && !isDoppelgangerWithOwnEntry) {
                if ((role.name === "Seer" || role.name === "Doppelganger" && player.doppelgangerCopy === "Seer") &&
                    player.selectedCards.at(-1).name.includes("middle-card") && player.selectedCards.at(-2).name.includes("middle-card")) {
                    buildCenterCards([player.selectedCards.at(-2), player.selectedCards.at(-1)], targetsContainer);
                } else {
                    player.selectedCards.forEach((selected, index) => {
                        if (selected.name.includes("middle-card")) {
                            buildCenterCards([selected], targetsContainer);
                        }
                        if (!selected.name.includes("middle-card")) {
                            targetsContainer.append(createSummaryCard(selected.name, cards.find(card => card.name === selected.name).role));
                        }

                        if (index < player.selectedCards.length - 1 && player.selectedCards.length > 1) {
                            const andText = document.createElement("span");
                            andText.className = "summary-and-text";
                            andText.textContent = "and";
                            targetsContainer.append(andText);
                        }
                    });
                }
            }
            if (role.name === "Copycat") {
                buildCenterCards([player.selectedCards[0]], targetsContainer);
                player.beginningRole = player.selectedCards[0].role;
                player.selectedCards.shift();
                if (player.beginningRole === "Doppelganger") {
                    player.doppelgangerCopy = player.selectedCards[0].role;
                }
            }
            if (role.name === "Werewolf") {
                const werewolves = lobby.cards.filter(card => !card.isMiddleCard && card.startingRole.toLowerCase().includes("wolf"));
                if (werewolves.length === 1 && player.selectedCards[0]?.name.includes("middle-card")) {
                    player.selectedCards.shift();
                }
            }
            if (role.name === "Alpha Wolf" || role.name === "Doppelganger" && player.doppelgangerCopy === "Alpha Wolf") {
                const centerCard4Role = cards.find(card => card.name === "middle-card4").role;
                cards.find(card => card.name === "middle-card4").role = cards.find(card => card.name === player.selectedCards.at(-1).name).role;
                cards.find(card => card.name === player.selectedCards.at(-1).name).role = centerCard4Role;
            }
            if (role.name === "Robber" || role.name === "Doppelganger" && player.doppelgangerCopy === "Robber" ||
                role.name === "Drunk" || role.name === "Doppelganger" && player.doppelgangerCopy === "Drunk") {
                const youRole = player.role;
                player.role = cards.find(card => card.name === player.selectedCards.at(-1).name).role;
                cards.find(card => card.name === player.selectedCards.at(-1).name).role = youRole;
            }
            if (player.selectedCards.length > 1) {
                if (role.name === "Witch" || role.name === "Doppelganger" && player.doppelgangerCopy === "Witch" ||
                    role.name === "Troublemaker" || role.name === "Doppelganger" && player.doppelgangerCopy === "Troublemaker") {
                    const player1Role = cards.find(card => card.name === player.selectedCards.at(-1).name).role;
                    cards.find(card => card.name === player.selectedCards.at(-1).name).role = cards.find(card => card.name === player.selectedCards.at(-2).name).role;
                    cards.find(card => card.name === player.selectedCards.at(-2).name).role = player1Role;
                }
            }
            if (role.name === "Village Idiot" || role.name === "Doppelganger" && player.doppelgangerCopy === "Village Idiot") {
                const myIndex = players.findIndex(p => p.name === player.name);
                const movedEveryoneLeft = player.selectedCards.at(-1).name === players[(myIndex + 1) % players.length].name;
                let cardsCopy = cards.filter(c => !c.name.includes("middle-card") && c.name !== player.name).map(card => ({...card}));
                if (movedEveryoneLeft) {
                    cardsCopy.reverse();
                }

                for (let i = 0; i < cardsCopy.length; i++) {
                    const currentCard = cards.find(card => card.name === cardsCopy[i].name);
                    const nextCard = cardsCopy[(i + 1) % cardsCopy.length];
                    currentCard.role = nextCard.role;
                }
                actionText.textContent = "moved everyone else's card to the " + (movedEveryoneLeft ? "left" : "right");
            }
        }
        if (role.name === "Insomniac") {
            targetsContainer.append(createSummaryCard(player.name, player.role));
        }
        if (role.name === "Mortician") {
            const randomActionRole = isCopy ? "Doppelganger-Mortician" : "Mortician";
            const randomAction = lobby.randomActions.find(action => action.role === randomActionRole).action;
            let resultText = actionText.textContent;
            if (randomAction.includes("yourself")) {
                resultText = "looked at themself";
                targetsContainer.append(createSummaryCard(player.name, player.role));
            }
            actionText.textContent = "";
            actionText.append(`was told "${randomAction}"`, document.createElement("br"), resultText);
        }
        itemDiv.append(targetsContainer);
        appendItem(itemDiv, role);
    }

    function buildOracleItem(oracle, question, answer, answerType) {
        const itemDiv = document.createElement("div");
        itemDiv.className = "summary-item";
        setLearnedLines(itemDiv, describeOracle({oracle, question, answer, answerType, cards}));
        itemDiv.append(createSummaryCard(oracle.name, oracle.startRole, true, oracle.name.includes("middle-card")));

        const hasAnsweredYes = answer.startsWith("Yes");
        const actionText = document.createElement("span");
        actionText.className = "summary-action-text";
        const askedText = `was asked "${question}"`;
        const answeredText = `and answered ${hasAnsweredYes ? "yes" : "no"}`;

        const targetsContainer = document.createElement("div");
        targetsContainer.className = "summary-targets";
        const selectedCards = oracle.selectedCards ?? [];
        const followUpText = document.createElement("span");
        followUpText.className = "summary-and-text";

        if (answerType === "exchange" && selectedCards.length > 0) {
            followUpText.textContent = "and swapped with";
            targetsContainer.append(followUpText);
            buildCenterCards([selectedCards[0]], targetsContainer);

            const swappedCard = cards.find(card => card.name === selectedCards[0].name);
            [oracle.role, swappedCard.role] = [swappedCard.role, oracle.role];
        }
        if (answerType.startsWith("view") && selectedCards.length > 0) {
            followUpText.textContent = "and looked at";
            targetsContainer.append(followUpText);
            buildCenterCards(selectedCards, targetsContainer);
        }

        if (targetsContainer.children.length === 0) {
            actionText.textContent = `${askedText} ${answeredText}`;
            itemDiv.append(actionText);
            return itemDiv;
        }
        actionText.append(askedText, document.createElement("br"), answeredText);
        itemDiv.append(actionText, targetsContainer);
        return itemDiv;
    }

    function buildBlobItem(player, randomAction) {
        const itemDiv = document.createElement("div");
        itemDiv.className = "summary-item";
        // The Blob task is public, so "What I learned" gets it from describeRandomActions.
        setLearnedLines(itemDiv, {});

        const actionText = document.createElement("span");
        actionText.className = "summary-action-text";
        actionText.textContent = `was told to ${describeBlobTask(randomAction, "themselves", "their")}`;

        itemDiv.append(createSummaryCard(player.name, player.startRole));
        itemDiv.append(actionText);
        return itemDiv;
    }

    function buildCenterCards(selectedCards, targetsContainer, isAlphaWolf = false) {
        const allMiddleCards = cards.filter(card => card.name.includes("middle-card"));
        const middleCardsWrapper = document.createElement("div");
        middleCardsWrapper.className = "summary-middle-wrapper";

        const centerCard4 = allMiddleCards.find(card => card.name === "middle-card4");
        if (centerCard4) {
            const alphaRow = document.createElement("div");
            alphaRow.className = "summary-alpha-row";

            const viewed = selectedCards.find(selected => selected.name === centerCard4.name);
            let cardElement = createSummaryCard(centerCard4.name, viewed ? centerCard4.role : "", !!viewed, true);
            if (isAlphaWolf) {
                cardElement = createSummaryCard(centerCard4.name, centerCard4.role, true, true);
            }
            cardElement.classList.add("summary-alpha-card-rotated");

            alphaRow.append(cardElement);
            middleCardsWrapper.append(alphaRow);
        }

        const standardRow = document.createElement("div");
        standardRow.className = "summary-standard-row";

        allMiddleCards.filter(c => c.name !== "middle-card4").forEach(mCard => {
            const viewed = selectedCards.find(selected => selected.name === mCard.name);
            standardRow.append(createSummaryCard(mCard.name, viewed ? cards.find(card => card.name === viewed.name).role : "", !!viewed, true));
        });

        middleCardsWrapper.append(standardRow);
        targetsContainer.append(middleCardsWrapper);
    }
}

export {buildGameSummary, buildWhatILearnedPanel};
