const fs = require('fs');
const path = require('path');

module.exports = async function restoreCommand(sock, chatId, msg, isOwner, filenameArg, botData, saveBotData) {
    if (!isOwner) {
        return await sock.sendMessage(chatId, { text: '❌ Owner only.' }, { quoted: msg });
    }
    const filename = path.basename(String(filenameArg || '').trim());
    if (!/^backup_[A-Za-z0-9_.-]+\.json$/.test(filename)) {
        return await sock.sendMessage(chatId, {
            text: '⚠️ Usage: .restore backup_<timestamp>.json\nThe backup file must already exist in the bot project’s backups/ folder.'
        }, { quoted: msg });
    }

    try {
        const backupPath = path.join(__dirname, '..', 'backups', filename);
        const backup = JSON.parse(fs.readFileSync(backupPath, 'utf8'));
        const restoredData = backup?.botData;
        if (!restoredData || typeof restoredData !== 'object' || Array.isArray(restoredData)) {
            throw new Error('Backup file does not contain valid botData');
        }
        if (!botData || typeof botData !== 'object' || typeof saveBotData !== 'function') {
            throw new Error('Bot data restore interface is unavailable');
        }

        for (const key of Object.keys(botData)) delete botData[key];
        Object.assign(botData, restoredData);
        saveBotData();
        await sock.sendMessage(chatId, { text: `✅ Bot settings restored from ${filename}.` }, { quoted: msg });
    } catch (error) {
        await sock.sendMessage(chatId, { text: `❌ Restore failed: ${error.message}` }, { quoted: msg });
    }
};
