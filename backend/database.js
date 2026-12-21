import {setAllRoles} from "./server.js";
import "dotenv/config";
import {MongoClient} from "mongodb";
import {readFile} from "fs/promises";
import {fileURLToPath} from "url";
import path from "path";

const currentDirectory = path.dirname(fileURLToPath(import.meta.url));
const rolesFilePath = path.join(currentDirectory, "roles.json");

const connectionString = "mongodb+srv://" + process.env.DATABASE_USERNAME + ":" + process.env.DATABASE_PASSWORD + "@cluster0.rwh4ibp.mongodb.net/?retryWrites=true&w=majority";
const client = new MongoClient(connectionString);
let database;

const connectionString2 = "mongodb+srv://" + process.env.DATABASE_NAME2 + ":" + process.env.DATABASE_PASSWORD2 + "@clocktowergames.hfnkicc.mongodb.net/?retryWrites=true&w=majority";
const client2 = new MongoClient(connectionString2);
let database2;

async function connectDatabase() {
    try {
        await client.connect();
        database = client.db("Wherewolf");
        setAllRoles(JSON.parse(await readFile(rolesFilePath, "utf-8")));
        console.log("MongoDB connected");

        await client2.connect();
        database2 = client2.db("Misc");
        console.log("MongoDB from Hobby Projects connected");
    }
    catch (error) {
        console.error("MongoDB Connection Error", error);
    }
}

async function saveGameToDatabase(lobby) {
    const connection = database.collection("games");
    const [lastGame] = await connection.find().sort({id: -1}).limit(1).toArray();
    const anyRandomRole = lobby.selectedRoles.find(role => role.isAnyRandom);
    connection.insertOne({
        id: (lastGame?.id ?? 0) + 1,
        lobbyName: lobby.name,
        selectedRoles: lobby.selectedRoles.map(role => role.name),
        cards: lobby.cards.map(card => {
            if (card.isMiddleCard) {
                return {
                    name: card.name,
                    roles: card.roleChain,
                    team: card.team
                }
            }
            return {
                name: card.name,
                roles: card.roleChain,
                team: card.team,
                vote: card.vote,
                voteAmount: lobby.cards.filter(card1 => card1.vote === card.name).length,
                isAlive: !card.dies,
                selectedCards: card.selectedCards.map(card => card.name),
                ...(lobby.hasDusk && {marks: card.markChain})
            }
        }),
        winningTeams: lobby.winningTeam,
        discussTime: lobby.discussTime,
        nightLength: lobby.nightTimer,
        messages: lobby.tempMessages.map(message => message.sender + ": " + message.message),
        randomActions: lobby.randomActions.map(action => {
            return {
                role: action.role,
                action: action.action
            }
        }),
        randomRoles: anyRandomRole ? {any_random: anyRandomRole.name} : {},
        startTime: lobby.startTime,
        endTime: new Date()
    });
}

async function getGames() {
    return await database.collection("games").find().toArray();
}

async function getLandOfWolfGames() {
    return await database2.collection("werewolfGames").find().toArray();
}

async function getLandOfWolfRoles() {
    const roles = await database2.collection("werewolfRoles").find().toArray();
    const games = await database2.collection("werewolfGames").find().toArray();

    const playedAmounts = new Map();

    for (const game of games) {
        for (const card of game.cards) {
            const startingRole = card.roles[0];
            playedAmounts.set(startingRole, (playedAmounts.get(startingRole) ?? 0) + 1);
        }
    }

    return roles.map(role => ({...role, gamesPlayed: playedAmounts.get(role.name) ?? 0}));
}

export {connectDatabase, saveGameToDatabase, getGames, getLandOfWolfGames, getLandOfWolfRoles};
