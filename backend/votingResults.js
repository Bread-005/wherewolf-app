function appendWinResult(lobby, team, text) {
    const canAppend = lobby.winningTeam.length > 0 && lobby.winningTeam !== "No-one";
    if (canAppend) {
        lobby.winningTeam += " and " + team;
        lobby.voteResultText = lobby.voteResultText.replace(/\.$/, "") + " and " + text[0].toLowerCase() + text.slice(1);
    } else {
        lobby.winningTeam = team;
        lobby.voteResultText = text;
    }
}

// The last mark in the chain is the one a player has now.
function getCurrentMark(player) {
    return player.markChain.at(-1);
}

// A player who left during voting has the vote "No-one", which matches no player.
function findVotedPlayer(players, voter) {
    return players.find(player => player.name === voter.vote);
}

/**
 * Moves players with the Mark of the Traitor to a Traitor team and checks if they have won.
 * The first Traitor gets Team "Traitor".
 * A Traitor from a different old team gets Team "Traitor-1", and so on.
 * A Traitor wins only if another member of their old team died.
 * A Traitor who is alone in their team keeps their team.
 * @param {object} lobby
 * @param {object[]} players
 */
function evaluateTraitors(lobby, players) {
    const traitors = players
        .filter(player => getCurrentMark(player) === "Instigator")
        .map(player => ({
            player,
            oldTeam: player.team,
            teammates: players.filter(other => other.id !== player.id && other.team === player.team)
        }))
        .filter(({teammates}) => teammates.length > 0);

    const oldTeams = [...new Set(traitors.map(({oldTeam}) => oldTeam))];
    oldTeams.forEach((oldTeam, index) => {
        const traitorTeam = index === 0 ? "Traitor" : "Traitor-" + index;
        const teamTraitors = traitors.filter(traitor => traitor.oldTeam === oldTeam);
        for (const {player} of teamTraitors) {
            player.team = traitorTeam;
        }
        if (teamTraitors.some(({teammates}) => teammates.some(teammate => teammate.dies))) {
            const names = teamTraitors.map(({player}) => player.name).join(" and ");
            appendWinResult(lobby, traitorTeam, "A teammate of " + names + " died.");
        }
    });
}

function evaluateVotingResults(lobby, players) {

    // check Cursed Transform three times because Doppelganger-Cursed and Copycat-Cursed
    for (let i = 0; i < 3; i++) {
        for (const player of players) {
            if (player.mainAbility === "Cursed") {
                for (const player1 of players) {
                    if (player1.mainAbility.toLowerCase().includes("wolf") && player1.vote === player.name) {
                        player.role = "Werewolf";
                        player.team = "Werewolf";
                        player.roleChain.push("Werewolf");
                    }
                }
            }
        }
    }

    // evaluate who has won
    for (const player of players) {
        player.voteAmount = 0;
        for (const player1 of players) {
            if (player.id === player1.id) continue;

            if (player1.vote === player.name) {
                player.voteAmount++;
            }
        }
    }

    for (const player of players) {
        if (player.mainAbility === "Prince") {
            player.voteAmount = 0;
        }
        if (player.mainAbility === "Bodyguard") {
            const votedPlayer = findVotedPlayer(players, player);
            if (votedPlayer) {
                votedPlayer.voteAmount = 0;
            }
        }
    }

    let mostVotes = 0;
    for (const player of players) {
        if (mostVotes < player.voteAmount) {
            mostVotes = player.voteAmount;
        }
    }
    if (mostVotes > 1) {
        for (const player of players) {
            if (player.voteAmount === mostVotes) {
                player.dies = true;
            }
        }

        for (const player of players) {
            if (player.mainAbility === "Bodyguard") {
                const votedPlayer = findVotedPlayer(players, player);
                if (votedPlayer) {
                    votedPlayer.dies = false;
                }
            }
        }

        // check Hunter deaths three times because Doppelganger-Hunter and Copycat-Hunter
        for (let i = 0; i < 3; i++) {
            for (const player of players) {
                if (player.mainAbility === "Hunter") {
                    const huntedPlayer = findVotedPlayer(players, player);
                    if (huntedPlayer) {
                        huntedPlayer.dies = true;
                    }

                    for (const bodyguard of players) {
                        if (bodyguard.mainAbility === "Bodyguard") {
                            const protectedPlayer = findVotedPlayer(players, bodyguard);
                            if (protectedPlayer) {
                                protectedPlayer.dies = false;
                            }
                        }
                    }
                }
            }
        }

        // The Prince can never die
        for (const player of players) {
            if (player.mainAbility === "Prince") {
                player.dies = false;
            }
        }
    }

    if (players.find(player => player.mainAbility.toLowerCase().includes("wolf"))) {
        lobby.voteResultText = "No werewolves died.";
        lobby.winningTeam = "Werewolf";

        if (players.find(p => (p.mainAbility.toLowerCase().includes("wolf")) && p.dies)) {
            lobby.voteResultText = "a werewolf died.";
            lobby.winningTeam = "Villager";
        }
    }

    if (!players.find(player => player.mainAbility.toLowerCase().includes("wolf"))) {
        if (!players.find(player => player.dies)) {
            lobby.voteResultText = "Everyone lives";
            lobby.winningTeam = "Villager";
        }
        if (players.find(player => player.dies)) {
            lobby.voteResultText = "Someone died";
            lobby.winningTeam = "No-one";
        }
        if (players.find(p => p.role === "Minion" && !p.dies)) {
            lobby.voteResultText = "The Minion survived";
            lobby.winningTeam = "Werewolf";
        }
        if (players.find(p => p.role === "Squire" && !p.dies)) {
            lobby.voteResultText = "The Squire survived";
            lobby.winningTeam = "Werewolf";
        }
        if (players.find(p => p.role === "Minion" && p.dies)) {
            lobby.voteResultText = "The Minion died";
            lobby.winningTeam = "Villager";
        }
        if (players.find(p => p.role === "Squire" && p.dies)) {
            lobby.voteResultText = "The Squire died";
            lobby.winningTeam = "Villager";
        }
        lobby.voteResultText += " and there are no werewolves.";
    }

    // evaluate if Tanner has won
    for (const player of players) {
        if (player.dies) {
            if (player.team.includes("Tanner") && player.mainAbility !== "Apprentice Tanner" ||
                player.mainAbility === "Apprentice Tanner" && !players.find(p => p.team.includes("Tanner") && p.mainAbility !== "Apprentice Tanner")) {
                if (lobby.winningTeam.includes("Werewolf")) {
                    lobby.voteResultText = "";
                    lobby.winningTeam = "";
                }
                appendWinResult(lobby, player.team, "The " + player.team + " died.");
            }
        }
    }

    // evaluate if Mortician has won
    for (const player of players) {
        if (player.team.includes("Mortician")) {
            const myIndex = players.findIndex(p => p.id === player.id);
            const leftNeighbor = players[(myIndex + 1) % players.length];
            const rightNeighbor = players[(myIndex - 1 + players.length) % players.length];

            if (leftNeighbor.dies || rightNeighbor.dies) {
                appendWinResult(lobby, player.team, "One of " + player.name + "'s neighbors died.")
            }
        }
    }

    // evaluate if Blob has won
    const blobAction = lobby.randomActions.find(action => action.role === "Blob");
    if (blobAction) {
        const actionText = blobAction.action.toLowerCase();
        for (const player of players) {
            if (player.team.includes("Blob")) {
                const blobIndex = players.findIndex(p => p.id === player.id);
                const blobPlayers = new Set();
                blobPlayers.add(player);

                let leftCount = 0;
                let rightCount = 0;

                if (actionText.includes("each side")) {
                    leftCount = parseInt(actionText.split(" ")[0]);
                    rightCount = parseInt(actionText.split(" ")[0]);
                }
                if (actionText.includes("left")) {
                    leftCount = parseInt(actionText.split(" ")[1]);
                }
                if (actionText.includes("right")) {
                    rightCount = parseInt(actionText.split(" ")[1]);
                }

                for (let i = 1; i <= leftCount; i++) {
                    const index = (blobIndex + i) % players.length;
                    blobPlayers.add(players[index]);
                }
                for (let i = 1; i <= rightCount; i++) {
                    const index = (blobIndex - i + players.length) % players.length;
                    blobPlayers.add(players[index]);
                }

                if (Array.from(blobPlayers).every(p => !p.dies)) {
                    appendWinResult(lobby, player.team, "All players in " + player.name + "'s Blob survived.");
                }
            }
        }
    }

    // Without an Assassin mark there is no target. This happens if the Assassin was in the center at dusk.
    // A player who got the Assassin card later (e.g. Drunk) is on Team Villager.
    if (!players.some(player => getCurrentMark(player) === "Assassin")) {
        for (const player of players.filter(player => player.team.includes("Assassin"))) {
            player.team = "Villager";
        }
    }

    // evaluate if Traitor has won
    evaluateTraitors(lobby, players);

    // evaluate if Assassin (and Doppelganger-Assassin) has won
    const hasMarkedPlayerDied = players.some(player => getCurrentMark(player) === "Assassin" && player.dies);
    const assassinTeams = [...new Set(players.filter(player => player.team.includes("Assassin")).map(player => player.team))];
    if (hasMarkedPlayerDied && assassinTeams.length > 0) {
        appendWinResult(lobby, assassinTeams.join(" and "), "The player with the Mark of the Assassin died.");
    }

    // evaluate if Sly Fox has won
    // If the Sly Fox wins, everyone else loses. So the Sly Fox replaces all earlier wins on purpose.
    for (const player of players) {
        if (player.team.includes("Sly Fox") && player.voteAmount === 0) {
            if (lobby.winningTeam.includes("Sly Fox")) {
                lobby.winningTeam += " and " + player.team;
            } else {
                lobby.winningTeam = player.team;
                lobby.voteResultText = "The Sly Fox received 0 votes.";
            }
        }
    }
}

// todo later: when there will be vampires and aliens in the future, then there can be epic battles.
//  If two evil teams are among the players, then the player with the most votes and the player with the second most votes die
//  -> Win conditions for Villagers and the evil teams change (if there are at least 2 evil teams among the players).
//  - Village must kill at least 1 evil team member from each team.
//  - Werewolves must all survive and kill at least 1 vampire.
//  - Vampires must all survive and kill at least 1 werewolf.
//  If two evil teams are selected but there is only one evil team among the players, then only the player with the most votes die

export {evaluateVotingResults};
