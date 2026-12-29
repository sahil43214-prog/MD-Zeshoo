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

function unwrapMessage(value) {
    let content = value;
    let isViewOnce = false;
    const visited = new Set();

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
        if (!media || typeof media !== 'object') continue;
        if (media.viewOnce === true || media.viewOnceV2 === true || media.isViewOnce === true) isViewOnce = true;
        return { content, isViewOnce, mediaType: type, media };
    }
    return { content, isViewOnce, mediaType: null, media: null };
}

function getQuoteContext(msg) {
    const message = msg?.message || {};
    const candidates = [
        message.extendedTextMessage?.contextInfo,
        message.ephemeralMessage?.message?.extendedTextMessage?.contextInfo,
        message.viewOnceMessage?.message?.extendedTextMessage?.contextInfo,
        message.viewOnceMessageV2?.message?.extendedTextMessage?.contextInfo,
        message.viewOnceMessageV2Extension?.message?.extendedTextMessage?.contextInfo,
    ];
    return candidates.find(context => context?.quotedMessage) || null;
}

function hasDownloadReference(media) {
    return Boolean(media && (media.directPath || media.url));
}

function sendReply(sock, from, msg, text) {
    return sock.sendMessage(from, { text }, msg ? { quoted: msg } : undefined);
}

async function vvCommand(sock, from, msg, messageLogs = {}) {
    const context = getQuoteContext(msg);
    if (!context?.quotedMessage) {
        return sendReply(sock, from, msg, 'Reply directly to a view-once image, video, or audio message with `.vv`.');
    }

    const quotedResult = unwrapMessage(context.quotedMessage);
    if (!quotedResult.media || !quotedResult.mediaType) {
        return sendReply(sock, from, msg, 'The replied message does not contain supported media. Supported types: image, video, and audio.');
    }
    if (!quotedResult.isViewOnce) {
        return sendReply(sock, from, msg, 'The replied media is not marked as view-once. Reply to the original view-once message and try again.');
    }

    let media = quotedResult.media;
    let mediaType = quotedResult.mediaType;

    // WhatsApp may omit directPath/url from contextInfo. Use the original incoming
    // message retained by index.js (same chat only) when the quoted node is incomplete.
    if (!hasDownloadReference(media) && context.stanzaId) {
        const cached = messageLogs?.[context.stanzaId];
        if (cached?.isViewOnce && cached.chatId === from && cached.rawMessage) {
            const original = unwrapMessage(cached.rawMessage);
            if (original.isViewOnce && original.media && original.mediaType && hasDownloadReference(original.media)) {
                media = original.media;
                mediaType = original.mediaType;
            }
        }
    }

    if (!hasDownloadReference(media)) {
        return sendReply(sock, from, msg, 'The original media is not available in the bot cache and WhatsApp omitted its download reference. The bot must have received that view-once message while online; then reply directly to it with `.vv`.');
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
