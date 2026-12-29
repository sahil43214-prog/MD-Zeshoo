const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { OWNER_COMMANDS } = require('../commands/menu-registry');
const backupCommand = require('../commands/backup');
const restoreCommand = require('../commands/restore');
const clearCommand = require('../commands/clear');

async function main() {
    const root = path.join(__dirname, '..');
    const index = fs.readFileSync(path.join(root, 'index.js'), 'utf8');
    const menuRegistry = fs.readFileSync(path.join(root, 'commands', 'menu-registry.js'), 'utf8');
    const dispatch = index.slice(index.indexOf('const commands = {'), index.indexOf('\n};', index.indexOf('const commands = {')) + 3);
    const builtins = menuRegistry.split('const BUILTIN_COMMANDS = [')[1].split('\n];')[0];
    const builtinNames = new Set([...builtins.matchAll(/\{ name: '([^']+)'/g)].map(match => match[1]));
    const registeredNames = new Set([...dispatch.matchAll(/^\s{4}([A-Za-z_$][\w$]*)\s*:/gm)].map(match => match[1]));
    const routeSource = index.slice(index.indexOf('switch (commandName)'), index.indexOf("case 'ownermenu'", index.indexOf('switch (commandName)')) + 100000);
    const actualMenuCommands = [...OWNER_COMMANDS].filter(name => registeredNames.has(name) || builtinNames.has(name));
    const missingRoutes = actualMenuCommands.filter(name => !routeSource.includes(`case '${name}'`));
    assert.deepStrictEqual(missingRoutes, [], `Owner menu commands missing dispatcher cases: ${missingRoutes.join(', ')}`);
    assert(index.includes('OWNER_COMMANDS.has(commandName) && !isOwner && !isSessionUser'), 'owner-only runtime gate missing');
    assert(index.includes("case 'backup': await commands.backup(this.sock, from, msg, true, botData)"), 'backup must receive live botData');
    assert(index.includes("case 'restore': await commands.restore(this.sock, from, msg, true, q, botData, saveBotData)"), 'restore must receive live botData and persistence callback');

    const sent = [];
    const sock = { sendMessage: async (to, payload, options) => { sent.push({ to, payload, options }); } };
    const msg = { key: { id: 'owner-menu-test' } };
    const originalData = { setting: 'before', flags: { active: true } };
    await backupCommand(sock, 'owner@s.whatsapp.net', msg, true, originalData);
    const backupMessage = sent.find(item => item.payload.document);
    assert(backupMessage, '.backup must deliver a JSON document');
    const filename = backupMessage.payload.fileName;
    assert(filename.startsWith('backup_') && filename.endsWith('.json'), 'backup filename must be valid');
    const persistedBackup = JSON.parse(fs.readFileSync(path.join(root, 'backups', filename), 'utf8'));
    assert.deepStrictEqual(persistedBackup.botData, originalData, 'backup must contain the current botData');

    const liveData = { setting: 'changed', obsolete: true };
    let saved = false;
    await restoreCommand(sock, 'owner@s.whatsapp.net', msg, true, filename, liveData, () => { saved = true; });
    assert.deepStrictEqual(liveData, originalData, 'restore must replace live botData');
    assert(saved, 'restore must persist restored data');

    const beforeDenied = sent.length;
    await backupCommand(sock, 'guest@s.whatsapp.net', msg, false, originalData);
    assert(sent.length === beforeDenied + 1, 'backup should reply when a non-owner is denied');
    assert(!sent.at(-1).payload.document, 'non-owner must not receive a backup file');

    await clearCommand(sock, 'owner@s.whatsapp.net', msg);
    assert(sent.at(-1).payload.text.includes('does not let bots bulk-clear'), 'clear must explain WhatsApp limitation truthfully');
    fs.unlinkSync(path.join(root, 'backups', filename));
    if (fs.readdirSync(path.join(root, 'backups')).length === 0) fs.rmdirSync(path.join(root, 'backups'));

    console.log(`owner-menu audit and tests: OK (${actualMenuCommands.length} registered owner commands/routes)`);
    console.log('backup/restore round-trip, owner denial, and clear-command checks: OK');
}

main().catch(error => {
    console.error(error);
    process.exitCode = 1;
});
