const { downloadContentFromMessage } = require('@whiskeysockets/baileys');

function unwrapViewOnce(quoted) {
    let content = quoted;
    let isViewOnce = false;
    for (let depth = 0; depth < 8 && content; depth += 1) {
        const wrapper = content.viewOnceMessage || content.viewOnceMessageV2 ||
            content.viewOnceMessageV2Extension || content.ephemeralMessage ||
            content.documentWithCaptionMessage;
        if (!wrapper?.message) break;
        if (wrapper !== content.ephemeralMessage && wrapper !== content.documentWithCaptionMessage) {
            isViewOnce = true;
        }
        content = wrapper.message;
    }
    return { content, isViewOnce };
}

async function vvCommand(sock, from, msg) {
    const quoted = msg.message?.extendedTextMessage?.contextInfo?.quotedMessage ||
        msg.message?.ephemeralMessage?.message?.extendedTextMessage?.contextInfo?.quotedMessage;
    if (!quoted) {
        return await sock.sendMessage(from, { text: '❌ Please reply to a View-Once message.' }, { quoted: msg });
    }

    const { content, isViewOnce } = unwrapViewOnce(quoted);
    const mediaEntry = Object.entries(content || {}).find(([key, value]) =>
        ['imageMessage', 'videoMessage', 'audioMessage'].includes(key) && value && typeof value === 'object'
    );
    if (!mediaEntry) {
        return await sock.sendMessage(from, { text: '❌ Not a View-Once image, video, or audio message.' }, { quoted: msg });
    }

    const [vType, media] = mediaEntry;
    if (!isViewOnce && media.viewOnce !== true && media.viewOnceV2 !== true && media.isViewOnce !== true) {
        return await sock.sendMessage(from, { text: '❌ Not a View-Once media message.' }, { quoted: msg });
    }

    try {
        const downloadType = vType.replace('Message', '');
        const stream = await downloadContentFromMessage(media, downloadType);
        const chunks = [];
        for await (const chunk of stream) chunks.push(chunk);
        const buffer = Buffer.concat(chunks);
        if (!buffer.length) throw new Error('Downloaded media is empty');

        if (vType === 'imageMessage') {
            await sock.sendMessage(from, { image: buffer, mimetype: media.mimetype || 'image/jpeg', caption: '✅ View-Once Image Downloaded' }, { quoted: msg });
        } else if (vType === 'videoMessage') {
            await sock.sendMessage(from, { video: buffer, mimetype: media.mimetype || 'video/mp4', caption: '✅ View-Once Video Downloaded' }, { quoted: msg });
        } else {
            await sock.sendMessage(from, { audio: buffer, mimetype: media.mimetype || 'audio/mp4', ptt: media.ptt === true }, { quoted: msg });
        }
    } catch (error) {
        await sock.sendMessage(from, { text: `❌ Failed to download View-Once media: ${error.message || 'media unavailable'}` }, { quoted: msg });
    }
}

module.exports = vvCommand;
