'use strict';

const { downloadContentFromMessage } = require('@whiskeysockets/baileys');

const VIEW_ONCE_WRAPPERS = [
    'viewOnceMessage',
    'viewOnceMessageV2',
    'viewOnceMessageV2Extension',
    'ephemeralMessage',
    'documentWithCaptionMessage',
];
const MEDIA_TYPES = {
    imageMessage: 'image',
    videoMessage: 'video',
    audioMessage: 'audio',
};

function unwrapQuotedMessage(value) {
    let content = value;
    let isViewOnce = false;
    const visited = new Set();

    // WhatsApp may nest ephemeral and view-once wrappers in either order.
    for (let depth = 0; depth < 12 && content && typeof content === 'object'; depth += 1) {
        if (visited.has(content)) break;
        visited.add(content);

        let next = null;
        for (const key of VIEW_ONCE_WRAPPERS) {
            const wrapper = content[key];
            if (!wrapper || typeof wrapper !== 'object') continue;
            if (key.startsWith('viewOnce')) isViewOnce = true;
            next = wrapper.message || wrapper;
            break;
        }
        if (!next || next === content) break;
        content = next;
    }

    for (const [key, type] of Object.entries(MEDIA_TYPES)) {
        const media = content?.[key];
        if (media && (media.viewOnce === true || media.viewOnceV2 === true || media.isViewOnce === true)) {
            isViewOnce = true;
            return { isViewOnce, mediaType: type, media };
        }
    }
    for (const [key, type] of Object.entries(MEDIA_TYPES)) {
        if (content?.[key] && typeof content[key] === 'object') {
            return { isViewOnce, mediaType: type, media: content[key] };
        }
    }
    return { isViewOnce, mediaType: null, media: null };
}

function getQuotedMessage(msg) {
    const message = msg?.message || {};
    const candidates = [
        message.extendedTextMessage?.contextInfo?.quotedMessage,
        message.ephemeralMessage?.message?.extendedTextMessage?.contextInfo?.quotedMessage,
        message.viewOnceMessage?.message?.extendedTextMessage?.contextInfo?.quotedMessage,
        message.viewOnceMessageV2?.message?.extendedTextMessage?.contextInfo?.quotedMessage,
        message.viewOnceMessageV2Extension?.message?.extendedTextMessage?.contextInfo?.quotedMessage,
    ];
    return candidates.find(candidate => candidate && typeof candidate === 'object') || null;
}

function sendReply(sock, from, msg, text) {
    return sock.sendMessage(from, { text }, msg ? { quoted: msg } : undefined);
}

async function vvCommand(sock, from, msg) {
    const quoted = getQuotedMessage(msg);
    if (!quoted) {
        return sendReply(sock, from, msg, 'Reply directly to a view-once image, video, or audio message with `.vv`.');
    }

    const { isViewOnce, mediaType, media } = unwrapQuotedMessage(quoted);
    if (!media || !mediaType) {
        return sendReply(sock, from, msg, 'The replied message does not contain supported media. Supported types: image, video, and audio.');
    }
    if (!isViewOnce) {
        return sendReply(sock, from, msg, 'The replied media is not marked as view-once. Reply to the original view-once message and try again.');
    }

    try {
        const stream = await downloadContentFromMessage(media, mediaType);
        const chunks = [];
        for await (const chunk of stream) {
            if (chunk?.length) chunks.push(Buffer.from(chunk));
        }
        const buffer = Buffer.concat(chunks);
        if (!buffer.length) throw new Error('WhatsApp returned an empty media stream.');

        if (mediaType === 'image') {
            return await sock.sendMessage(from, {
                image: buffer,
                mimetype: media.mimetype || 'image/jpeg',
                caption: 'View-once image recovered.',
            }, { quoted: msg });
        }
        if (mediaType === 'video') {
            return await sock.sendMessage(from, {
                video: buffer,
                mimetype: media.mimetype || 'video/mp4',
                caption: 'View-once video recovered.',
            }, { quoted: msg });
        }
        return await sock.sendMessage(from, {
            audio: buffer,
            mimetype: media.mimetype || 'audio/ogg; codecs=opus',
            ptt: media.ptt === true,
        }, { quoted: msg });
    } catch (error) {
        const details = error?.message ? ` (${error.message})` : '';
        return sendReply(sock, from, msg, `Could not download this view-once media${details}. It may have expired or WhatsApp may no longer provide the media.`);
    }
}

module.exports = vvCommand;
