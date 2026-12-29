const fs = require('fs');
const path = require('path');

module.exports = async function backupCommand(sock, chatId, msg, isOwner, botData) {
    if (!isOwner) {
        return await sock.sendMessage(chatId, { text: '❌ Owner only.' }, { quoted: msg });
    }
    if (!botData || typeof botData !== 'object' || Array.isArray(botData)) {
        return await sock.sendMessage(chatId, { text: '❌ Current bot data is unavailable; backup was not created.' }, { quoted: msg });
    }

    try {
        const backupDir = path.join(__dirname, '..', 'backups');
        fs.mkdirSync(backupDir, { recursive: true });
        const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
        const filename = `backup_${timestamp}.json`;
        const backup = {
            format: 'md-zeshoo-bot-data-backup',
            version: 1,
            createdAt: new Date().toISOString(),
            botData
        };
        const json = JSON.stringify(backup, null, 2);
        fs.writeFileSync(path.join(backupDir, filename), json, { encoding: 'utf8', flag: 'wx' });
        await sock.sendMessage(chatId, {
            document: Buffer.from(json, 'utf8'),
            mimetype: 'application/json',
            fileName: filename,
            caption: '✅ Bot settings backup created. Keep this JSON file safe; use .restore <filename> to restore a local backup.'
        }, { quoted: msg });
    } catch (error) {
        await sock.sendMessage(chatId, { text: `❌ Backup failed: ${error.message}` }, { quoted: msg });
    }
};
