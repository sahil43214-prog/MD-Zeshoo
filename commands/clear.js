module.exports = async function clearCommand(sock, chatId, msg) {
    return await sock.sendMessage(chatId, {
        text: 'ℹ️ WhatsApp does not let bots bulk-clear chat history. To clear this chat, open the chat options in WhatsApp and choose “Clear chat”.'
    }, { quoted: msg });
};
