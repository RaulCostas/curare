import { Injectable, OnModuleInit, OnModuleDestroy, Inject, forwardRef, BadRequestException, NotFoundException, HttpException } from '@nestjs/common';
import makeWASocket, {
    DisconnectReason,
    fetchLatestBaileysVersion,
    jidNormalizedUser,
    normalizeMessageContent,
    generateMessageIDV2,
    proto,
} from '@whiskeysockets/baileys';
import * as QRCode from 'qrcode';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, DataSource } from 'typeorm';
import { PacientesService } from '../pacientes/pacientes.service';
import { DoctorsService } from '../doctors/doctors.service';
import { AgendaService } from '../agenda/agenda.service';
import { PagosService } from '../pagos/pagos.service';
import { ProformasService } from '../proformas/proformas.service';
import { HistoriaClinicaService } from '../historia_clinica/historia_clinica.service';
import { PersonalService } from '../personal/personal.service';
import { EspecialidadService } from '../especialidad/especialidad.service';
import { ChatbotIntentosService } from './chatbot-intentos.service';
import { ChatbotIntento } from './entities/chatbot-intento.entity';
import { WhatsappSession } from './entities/whatsapp-session.entity';
import { ChatbotPdfService } from './chatbot-pdf.service';
import { deduplicateHistoria, isBillableHistoria } from '../utils/historia-utils';
import { InventarioService } from '../inventario/inventario.service';
import { DatosCentroDentalService } from '../datos_centro_dental/datos_centro_dental.service';
import pino from 'pino';
import * as fs from 'fs';
import * as path from 'path';
import { BIRTHDAY_IMAGE_BASE64 } from './assets/birthday-image.asset';

// @ts-ignore
import { decryptPollVote } from '@whiskeysockets/baileys/lib/Utils/process-message.js';
// @ts-ignore
import { getKeyAuthor } from '@whiskeysockets/baileys/lib/Utils/generics.js';

interface SessionState {
    sock: any;
    qrCode: string | null;
    status: 'disconnected' | 'connecting' | 'connected' | 'qr';
    intentionalDisconnect: boolean;
    initializationStartTime: number | null;
    initializationTimeout: NodeJS.Timeout | null;
    reconnectTimeout: NodeJS.Timeout | null;
    reconnectAttempts: number;
    userSessions: Map<string, { type: string, timestamp: number, citaId?: number, attempts?: number }>;
    pollStore: Map<string, { message: any, citaId: number }>;
    processedMessageIds: Set<string>;
    botSentMessageIds: Set<string>;
    humanInteractionTimestamps: Map<string, number>;
}

@Injectable()
export class ChatbotService implements OnModuleInit, OnModuleDestroy {
    private sessions = new Map<number, SessionState>();
    private sendingBirthdayIds = new Set<number>();

    constructor(
        private readonly pacientesService: PacientesService,
        private readonly agendaService: AgendaService,
        private readonly pagosService: PagosService,
        @Inject(forwardRef(() => ProformasService))
        private readonly proformasService: ProformasService,
        private readonly historiaClinicaService: HistoriaClinicaService,
        private readonly intentosService: ChatbotIntentosService,
        private readonly pdfService: ChatbotPdfService,
        private readonly doctorsService: DoctorsService,
        private readonly inventarioService: InventarioService,
        private readonly personalService: PersonalService,
        private readonly especialidadService: EspecialidadService,
        private readonly datosCentroDentalService: DatosCentroDentalService,
        private readonly dataSource: DataSource,
        @InjectRepository(WhatsappSession)
        private readonly whatsappSessionRepository: Repository<WhatsappSession>,
    ) { }

    private getSession(): SessionState {
        if (!this.sessions.has(1)) {
            this.sessions.set(1, {
                sock: null,
                qrCode: null,
                status: 'disconnected',
                intentionalDisconnect: false,
                initializationStartTime: null,
                initializationTimeout: null,
                reconnectTimeout: null,
                reconnectAttempts: 0,
                userSessions: new Map(),
                pollStore: new Map(),
                processedMessageIds: new Set(),
                botSentMessageIds: new Set(),
                humanInteractionTimestamps: new Map(),
            });
        }
        return this.sessions.get(1)!;
    }

    private clearUserSession(session: SessionState, jid: string, force = false) {
        if (!jid) return;
        const current = session.userSessions.get(jid);
        if (!force && current && current.type === 'waiting_agenda_response') {
            return;
        }
        session.userSessions.delete(jid);
        const clean = jid.split('@')[0].split(':')[0].replace(/\D/g, '');
        if (clean && clean.length >= 7) {
            for (const [key, val] of Array.from(session.userSessions.entries())) {
                if (!force && val.type === 'waiting_agenda_response') {
                    continue;
                }
                if (key.includes(clean)) {
                    session.userSessions.delete(key);
                }
            }
        }
    }

    private registerBotMessageId(session: SessionState, msgId?: string) {
        if (!msgId) return;
        session.botSentMessageIds.add(msgId);
        session.processedMessageIds.add(msgId);
        if (session.botSentMessageIds.size > 1000) {
            const firstItem = session.botSentMessageIds.values().next().value;
            if (firstItem) session.botSentMessageIds.delete(firstItem);
        }
        if (session.processedMessageIds.size > 1000) {
            const firstItem = session.processedMessageIds.values().next().value;
            if (firstItem) session.processedMessageIds.delete(firstItem);
        }
    }

    private isHumanAuthoredContent(message: any): boolean {
        if (!message) return false;
        const unwrapped = normalizeMessageContent(message) || message;
        return Boolean(
            unwrapped.conversation ||
            unwrapped.extendedTextMessage?.text ||
            unwrapped.imageMessage ||
            unwrapped.videoMessage ||
            unwrapped.documentMessage ||
            unwrapped.audioMessage ||
            unwrapped.stickerMessage ||
            unwrapped.locationMessage ||
            unwrapped.contactMessage
        );
    }

    private async resolveJidVariants(
        session: SessionState,
        rawJid?: string,
        altJid?: string
    ): Promise<{
        pnJid: string | null;
        lidJid: string | null;
        cleanPhone: string;
        last8: string;
        keys: string[];
    }> {
        const keysSet = new Set<string>();
        let pnJid: string | null = null;
        let lidJid: string | null = null;

        const addCandidate = (candidate?: string | null) => {
            if (!candidate || typeof candidate !== 'string') return;
            keysSet.add(candidate);
            const normalized = jidNormalizedUser(candidate);
            if (normalized) keysSet.add(normalized);

            if (normalized.endsWith('@s.whatsapp.net')) {
                pnJid = pnJid || normalized;
            } else if (normalized.endsWith('@lid') || normalized.endsWith('@hosted.lid')) {
                lidJid = lidJid || normalized;
            }
        };

        addCandidate(rawJid);
        addCandidate(altJid);

        const lidMapping = session.sock?.signalRepository?.lidMapping;
        if (lidMapping) {
            try {
                if (!pnJid && lidJid && typeof lidMapping.getPNForLID === 'function') {
                    const mappedPn = await lidMapping.getPNForLID(lidJid);
                    if (mappedPn) {
                        const normalizedPn = jidNormalizedUser(mappedPn);
                        addCandidate(normalizedPn);
                    }
                }
                if (!lidJid && pnJid && typeof lidMapping.getLIDForPN === 'function') {
                    const mappedLid = await lidMapping.getLIDForPN(pnJid);
                    if (mappedLid) {
                        const normalizedLid = jidNormalizedUser(mappedLid);
                        addCandidate(normalizedLid);
                    }
                }
            } catch (err) {
                console.warn(`[Chatbot] [CURARE] No se pudo resolver mapeo LID/PN para ${rawJid}:`, err?.message || err);
            }
        }

        let cleanPhone = '';
        let last8 = '';

        if (pnJid) {
            cleanPhone = (pnJid as string).split('@')[0].split(':')[0].replace(/\D/g, '');
            if (cleanPhone) {
                keysSet.add(cleanPhone);
                keysSet.add(`${cleanPhone}@s.whatsapp.net`);
                last8 = cleanPhone.slice(-8);
                if (last8.length >= 7) {
                    keysSet.add(last8);
                }
            }
        } else if (rawJid) {
            const rawDigits = rawJid.split('@')[0].split(':')[0].replace(/\D/g, '');
            if (rawDigits) {
                keysSet.add(rawDigits);
                if (!rawJid.endsWith('@lid') && !rawJid.endsWith('@hosted.lid')) {
                    cleanPhone = rawDigits;
                    last8 = rawDigits.slice(-8);
                    if (last8.length >= 7) keysSet.add(last8);
                }
            }
        }

        if (lidJid) {
            const lidDigits = (lidJid as string).split('@')[0].split(':')[0].replace(/\D/g, '');
            if (lidDigits) keysSet.add(lidDigits);
        }

        return {
            pnJid,
            lidJid,
            cleanPhone,
            last8,
            keys: Array.from(keysSet),
        };
    }

    async onModuleInit() {
        console.log('[Chatbot] Starting initialization...');
        this.initialize().catch(err => {
            console.error(`[Chatbot] Failed to initialize session:`, err);
        });
    }

    private cleanupSocket(session: SessionState) {
        if (!session.sock) return;
        const oldSock = session.sock;
        session.sock = null;
        try {
            oldSock.ev?.removeAllListeners('connection.update');
            oldSock.ev?.removeAllListeners('creds.update');
            oldSock.ev?.removeAllListeners('messages.upsert');
        } catch (e) { }
        try {
            oldSock.end(undefined);
        } catch (e) { }
    }

    async onModuleDestroy() {
        for (const [, session] of this.sessions.entries()) {
            if (session.initializationTimeout) {
                clearTimeout(session.initializationTimeout);
                session.initializationTimeout = null;
            }
            if (session.reconnectTimeout) {
                clearTimeout(session.reconnectTimeout);
                session.reconnectTimeout = null;
            }
            session.intentionalDisconnect = true;
            this.cleanupSocket(session);
        }
    }

    private scheduleReconnect(session: SessionState, isReplaced: boolean, statusCode?: number, errorMsg?: string) {
        if (session.reconnectTimeout) {
            clearTimeout(session.reconnectTimeout);
            session.reconnectTimeout = null;
        }
        const attempt = session.reconnectAttempts;
        session.reconnectAttempts = Math.min(session.reconnectAttempts + 1, 10);

        const delayMs = isReplaced
            ? Math.min(15000 + attempt * 5000, 60000)
            : Math.min(3000 * Math.pow(2, Math.min(attempt, 4)), 30000);

        console.log(`[Chatbot] [CURARE] Programando reconexión en ${delayMs}ms (intento #${attempt + 1}, statusCode=${statusCode ?? 'N/A'}, replaced=${isReplaced}, error="${errorMsg || ''}")`);
        session.reconnectTimeout = setTimeout(() => {
            session.reconnectTimeout = null;
            if (!session.intentionalDisconnect) {
                this.initialize().catch(err => {
                    console.error(`[Chatbot] [CURARE] Error en reconexión programada:`, err);
                });
            }
        }, delayMs);
    }

    async initialize() {
        const session = this.getSession();
        if (session.status === 'connected' || session.status === 'connecting') {
            console.log(`[Chatbot] [CURARE] Already connected or connecting. Skipping initialization.`);
            return;
        }

        if (session.reconnectTimeout) {
            clearTimeout(session.reconnectTimeout);
            session.reconnectTimeout = null;
        }

        this.cleanupSocket(session);

        session.intentionalDisconnect = false;
        session.status = 'connecting';
        session.initializationStartTime = Date.now();

        if (session.initializationTimeout) {
            clearTimeout(session.initializationTimeout);
        }

        session.initializationTimeout = setTimeout(() => {
            if (session.status === 'connecting') {
                console.log(`[Chatbot] [CURARE] Initialization timeout - resetting to disconnected`);
                session.status = 'disconnected';
                session.qrCode = null;
                session.initializationStartTime = null;
                this.cleanupSocket(session);
            }
        }, 60000);

        try {
            const { state, saveCreds } = await this.useDatabaseAuthState(1);

            const { version, isLatest } = await fetchLatestBaileysVersion();
            console.log(`[Chatbot] [CURARE] Initializing (WA version: ${version.join('.')}, isLatest: ${isLatest})...`);

            const currentSock = makeWASocket({
                version,
                logger: pino({ level: 'error' }) as any,
                auth: {
                    creds: state.creds,
                    keys: state.keys,
                },
                generateHighQualityLinkPreview: true,
                browser: ['CURARE Chatbot', 'Chrome', '1.0.0'],
                connectTimeoutMs: 60000,
                defaultQueryTimeoutMs: 60000,
                keepAliveIntervalMs: 10000,
                emitOwnEvents: true,
                retryRequestDelayMs: 250,
                getMessage: async (key) => {
                    if (key.id && session.pollStore.has(key.id)) {
                        return session.pollStore.get(key.id)!.message;
                    }
                    return undefined;
                }
            });
            session.sock = currentSock;

            console.log(`[Chatbot] [CURARE] Socket created. Setting up event listeners...`);

            currentSock.ev.on('connection.update', async (update: any) => {
                if (session.sock !== currentSock) return;
                const { connection, lastDisconnect, qr } = update;
                const elapsed = session.initializationStartTime ? Date.now() - session.initializationStartTime : 0;
                console.log(`[Chatbot] [CURARE] Connection Update:`, { connection, qr: qr ? 'QR RECEIVED' : 'NO QR', elapsed: `${elapsed}ms` });

                if (qr) {
                    session.status = 'qr';
                    session.qrCode = await QRCode.toDataURL(qr);
                    console.log(`[Chatbot] [CURARE] QR Code generated`);

                    if (session.initializationTimeout) {
                        clearTimeout(session.initializationTimeout);
                        session.initializationTimeout = null;
                    }
                }

                if (connection === 'close') {
                    const statusCode = (lastDisconnect?.error as any)?.output?.statusCode;
                    const errorMsg = lastDisconnect?.error?.message || 'Unknown error';
                    const shouldReconnect = statusCode !== DisconnectReason.loggedOut;
                    const isReplaced = statusCode === DisconnectReason.connectionReplaced || /conflict/i.test(errorMsg);
                    console.log(`[Chatbot] [CURARE] Connection closed. Reconnecting:`, shouldReconnect, 'statusCode:', statusCode, 'Error:', errorMsg);
                    session.status = 'disconnected';
                    session.qrCode = null;
                    session.initializationStartTime = null;

                    if (session.initializationTimeout) {
                        clearTimeout(session.initializationTimeout);
                        session.initializationTimeout = null;
                    }

                    this.cleanupSocket(session);

                    if (shouldReconnect && !session.intentionalDisconnect) {
                        this.scheduleReconnect(session, isReplaced, statusCode, errorMsg);
                    } else {
                        console.log(`[Chatbot] [CURARE] Logged out or Intentional Disconnect.`);
                    }
                } else if (connection === 'open') {
                    console.log(`[Chatbot] [CURARE] Connection opened successfully`);
                    session.status = 'connected';
                    session.qrCode = null;
                    session.initializationStartTime = null;
                    session.reconnectAttempts = 0;

                    if (session.initializationTimeout) {
                        clearTimeout(session.initializationTimeout);
                        session.initializationTimeout = null;
                    }
                    if (session.reconnectTimeout) {
                        clearTimeout(session.reconnectTimeout);
                        session.reconnectTimeout = null;
                    }
                }
            });

            currentSock.ev.on('creds.update', saveCreds);

            currentSock.ev.on('messages.upsert', async (m: any) => {
                if (session.sock !== currentSock) return;

                const isNotify = m.type === 'notify';
                const isAppend = m.type === 'append';
                if (!isNotify && !isAppend) {
                    console.log(`[Chatbot] [CURARE] messages.upsert ignorado: type=${m.type}, count=${m.messages?.length || 0}`);
                    return;
                }

                console.log(`[Chatbot] [CURARE] messages.upsert recibido: type=${m.type}, count=${m.messages?.length || 0}`);

                const REMINDER_MAX_AGE_MS = 48 * 60 * 60 * 1000;
                const GENERAL_MAX_AGE_MS = 5 * 60 * 1000;

                for (const msg of m.messages || []) {
                    try {
                        const msgId = msg.key?.id;

                        // Si el mensaje llegó sin contenido descifrado (ej. CIPHERTEXT esperando reintento de Baileys),
                        // NO registrarlo en processedMessageIds para que al llegar el reintento descifrado con el mismo ID sí se procese.
                        if (!msg.message || msg.messageStubType) {
                            console.log(`[Chatbot] [CURARE] Mensaje sin contenido descifrado (type=${m.type}, stubType=${msg.messageStubType}, params=${JSON.stringify(msg.messageStubParameters || [])}) id=${msgId} from=${msg.key?.remoteJid} fromMe=${msg.key?.fromMe}. Esperando reintento...`);
                            continue;
                        }

                        if (msgId) {
                            if (session.processedMessageIds.has(msgId)) {
                                continue;
                            }
                            session.processedMessageIds.add(msgId);
                            if (session.processedMessageIds.size > 1000) {
                                const firstItem = session.processedMessageIds.values().next().value;
                                if (firstItem) session.processedMessageIds.delete(firstItem);
                            }
                        }

                        const rawTs = typeof msg.messageTimestamp === 'object' && msg.messageTimestamp !== null && typeof msg.messageTimestamp.toNumber === 'function'
                            ? msg.messageTimestamp.toNumber()
                            : Number(msg.messageTimestamp);
                        const msgTimestamp = rawTs ? rawTs * 1000 : 0;
                        const ageMs = msgTimestamp ? (Date.now() - msgTimestamp) : 0;

                        // Mensajes 'append' (ej. en cola tras reconexión o historial):
                        // ignorar mensajes salientes y mensajes con más de 48h; solo permitir respuestas explícitas A/B de recordatorio.
                        if (isAppend) {
                            if (msg.key?.fromMe) continue;
                            if (msgTimestamp && ageMs > REMINDER_MAX_AGE_MS) continue;
                            await this.handleMessage(msg, { onlyAgendaReminder: true, upsertType: 'append', ageMs });
                            continue;
                        }

                        // Mensajes 'notify' antiguos (>5 min): solo permitir respuestas explícitas A/B dentro de las 48h
                        const isStaleForGeneral = Boolean(msgTimestamp && ageMs > GENERAL_MAX_AGE_MS);
                        if (msgTimestamp && ageMs > REMINDER_MAX_AGE_MS) {
                            console.log(`[Chatbot] [CURARE] Mensaje ignorado por antigüedad (${Math.round(ageMs / 1000)}s > 48h) id=${msgId} from=${msg.key?.remoteJid}`);
                            continue;
                        }

                        // Mensajes salientes ('fromMe'):
                        if (msg.key.fromMe) {
                            if (isStaleForGeneral) continue;
                            const outMsgId = msg.key?.id;
                            if (outMsgId && session.botSentMessageIds.has(outMsgId)) {
                                // Este mensaje fue enviado automáticamente por el propio bot (recordatorio, bienvenida, respuesta, etc.)
                                session.botSentMessageIds.delete(outMsgId);
                                continue;
                            }

                            // Ignorar mensajes de protocolo, sincronización, reacciones o eventos sin contenido real enviado por un humano
                            if (!this.isHumanAuthoredContent(msg.message)) {
                                continue;
                            }

                            // El mensaje fue enviado MANUALMENTE por el personal desde WhatsApp Web o el móvil:
                            const targetJid = msg.key?.remoteJid;
                            if (targetJid) {
                                const variants = await this.resolveJidVariants(session, targetJid, msg.key?.remoteJidAlt);
                                console.log(`[Chatbot] [CURARE] Mensaje manual del operador detectado hacia ${variants.pnJid || targetJid}. Pausando respuestas generales del chatbot (30 min).`);
                                // Limpiar solo sesiones generales, preservando 'waiting_agenda_response' para no romper confirmaciones A/B pendientes
                                for (const key of variants.keys) {
                                    this.clearUserSession(session, key, false);
                                }

                                // Registramos marca de tiempo de intervención humana en todas las variantes (PN, LID, dígitos)
                                const now = Date.now();
                                for (const key of variants.keys) {
                                    session.humanInteractionTimestamps.set(key, now);
                                }
                            }
                            continue;
                        }

                        const pollUpdateMessage = msg.message?.pollUpdateMessage || msg.message?.messageContextInfo?.message?.pollUpdateMessage;
                        if (pollUpdateMessage) {
                            try {
                                const creationMsgKey = pollUpdateMessage.pollCreationMessageKey;
                                if (session.pollStore.has(creationMsgKey.id)) {
                                    const { message: pollMsg, citaId } = session.pollStore.get(creationMsgKey.id)!;

                                    const meIdNormalised = jidNormalizedUser(session.sock?.user?.id || '');
                                    const pollCreatorJid = getKeyAuthor(creationMsgKey, meIdNormalised);
                                    const voterJid = getKeyAuthor(msg.key, meIdNormalised);
                                    const pollEncKey = pollMsg.messageContextInfo?.messageSecret!;

                                    const voteMsg = decryptPollVote(
                                        pollUpdateMessage.vote as any,
                                        {
                                            pollEncKey,
                                            pollCreatorJid,
                                            pollMsgId: creationMsgKey.id!,
                                            voterJid,
                                        }
                                    );

                                    if (voteMsg.selectedOptions && voteMsg.selectedOptions.length > 0) {
                                        const selectedOption = voteMsg.selectedOptions[0];
                                        await this.handleAgendaPollResponse(selectedOption as any, citaId, msg.key.remoteJid!);
                                    }
                                }
                            } catch (err) {
                                console.error('[Chatbot] [CURARE] Error processing poll vote:', err);
                            }
                        }

                        await this.handleMessage(msg, { onlyAgendaReminder: isStaleForGeneral, upsertType: 'notify', ageMs });
                    } catch (msgErr) {
                        console.error(`[Chatbot] [CURARE] Error procesando mensaje entrante id=${msg?.key?.id} from=${msg?.key?.remoteJid}:`, msgErr);
                    }
                }
            });

        } catch (error) {
            console.error(`[Chatbot] [CURARE] Critical Error initializing Baileys:`, error);
            session.status = 'disconnected';
            session.qrCode = null;
            session.initializationStartTime = null;

            if (session.initializationTimeout) {
                clearTimeout(session.initializationTimeout);
                session.initializationTimeout = null;
            }
        }
    }

    private async useDatabaseAuthState(clinicId: number = 1) {
        const { BufferJSON, initAuthCreds } = await import('@whiskeysockets/baileys');
        let creds: any;
        const keyLocks = new Map<string, Promise<any>>();

        const runSerialized = async <T>(lockKey: string, fn: () => Promise<T>): Promise<T> => {
            const prev = keyLocks.get(lockKey) || Promise.resolve();
            const next = prev.catch(() => undefined).then(fn);
            keyLocks.set(lockKey, next);
            try {
                return await next;
            } finally {
                if (keyLocks.get(lockKey) === next) {
                    keyLocks.delete(lockKey);
                }
            }
        };

        const credsRows = await this.whatsappSessionRepository.find({
            where: { type: 'creds' },
            order: { id: 'DESC' }
        });
        const sessionCreds = credsRows[0];
        if (credsRows.length > 1) {
            await this.whatsappSessionRepository.remove(credsRows.slice(1));
        }

        if (sessionCreds) {
            creds = JSON.parse(JSON.stringify(sessionCreds.data), BufferJSON.reviver);
        } else {
            creds = initAuthCreds();
        }

        const saveCreds = async () => {
            await runSerialized('creds', async () => {
                const existingRows = await this.whatsappSessionRepository.find({
                    where: { type: 'creds' },
                    order: { id: 'DESC' }
                });
                const serializedCreds = JSON.parse(JSON.stringify(creds, BufferJSON.replacer));
                if (existingRows.length > 0) {
                    existingRows[0].data = serializedCreds;
                    await this.whatsappSessionRepository.save(existingRows[0]);
                    if (existingRows.length > 1) {
                        await this.whatsappSessionRepository.remove(existingRows.slice(1));
                    }
                } else {
                    const newSession = this.whatsappSessionRepository.create({
                        type: 'creds',
                        data: serializedCreds
                    });
                    await this.whatsappSessionRepository.save(newSession);
                }
            });
        };

        return {
            state: {
                creds,
                keys: {
                    get: async (type: string, ids: string[]) => {
                        const data: { [id: string]: any } = {};
                        await Promise.all(
                            ids.map(async (id) => {
                                const typeKey = `key-${type}`;
                                const key = await this.whatsappSessionRepository.findOne({
                                    where: { type: typeKey, keyId: id },
                                    order: { id: 'DESC' }
                                });
                                if (key) {
                                    let value = JSON.parse(JSON.stringify(key.data), BufferJSON.reviver);
                                    if (type === 'app-state-sync-key' && value) {
                                        value = proto.Message.AppStateSyncKeyData.fromObject(value);
                                    }
                                    data[id] = value;
                                }
                            })
                        );
                        return data;
                    },
                    set: async (data: any) => {
                        for (const type in data) {
                            for (const id in data[type]) {
                                const value = data[type][id];
                                const typeKey = `key-${type}`;
                                await runSerialized(`${typeKey}:${id}`, async () => {
                                    const existingRows = await this.whatsappSessionRepository.find({
                                        where: { type: typeKey, keyId: id },
                                        order: { id: 'DESC' }
                                    });

                                    if (value) {
                                        const serialized = JSON.parse(JSON.stringify(value, BufferJSON.replacer));
                                        if (existingRows.length > 0) {
                                            existingRows[0].data = serialized;
                                            await this.whatsappSessionRepository.save(existingRows[0]);
                                            if (existingRows.length > 1) {
                                                await this.whatsappSessionRepository.remove(existingRows.slice(1));
                                            }
                                        } else {
                                            const newKey = this.whatsappSessionRepository.create({
                                                type: typeKey,
                                                keyId: id,
                                                data: serialized
                                            });
                                            await this.whatsappSessionRepository.save(newKey);
                                        }
                                    } else {
                                        if (existingRows.length > 0) {
                                            await this.whatsappSessionRepository.remove(existingRows);
                                        }
                                    }
                                });
                            }
                        }
                    }
                }
            },
            saveCreds
        };
    }

    async handleMessage(msg: any, meta?: { onlyAgendaReminder?: boolean; upsertType?: string; ageMs?: number }) {
        const onlyAgendaReminder = Boolean(meta?.onlyAgendaReminder);
        const upsertType = meta?.upsertType || 'notify';
        const ageSec = meta?.ageMs ? Math.round(meta.ageMs / 1000) : 0;
        const session = this.getSession();
        const rawRemoteJid = msg.key?.remoteJid;

        if (!rawRemoteJid) {
            console.log(`[Chatbot] [CURARE] No remoteJid found, skipping.`);
            return;
        }

        const isGroup = rawRemoteJid.endsWith('@g.us');
        const rawSenderJid = msg.key.participant || rawRemoteJid;
        const altJid = isGroup ? msg.key?.participantAlt : msg.key?.remoteJidAlt;

        const jidVariants = await this.resolveJidVariants(session, rawSenderJid, altJid);
        const remoteJid = isGroup ? rawRemoteJid : (jidVariants.pnJid || rawRemoteJid);
        const senderJid = jidVariants.pnJid || rawSenderJid;

        if (rawRemoteJid.endsWith('@lid') && jidVariants.pnJid) {
            console.log(`[Chatbot] [CURARE] Normalized @lid incoming message ${rawRemoteJid} -> ${jidVariants.pnJid}`);
        }

        const phonePart = senderJid.split('@')[0];
        const phone = phonePart.split(':')[0];
        const cleanPhonePart = jidVariants.cleanPhone || phone.replace(/\D/g, '');
        const last8Digits = jidVariants.last8 || cleanPhonePart.slice(-8);

        // Desenvolver mensajes temporales (ephemeralMessage), viewOnce, editados, etc.
        const unwrappedMessage = normalizeMessageContent(msg.message) || msg.message;

        const text =
            unwrappedMessage?.conversation ||
            unwrappedMessage?.extendedTextMessage?.text ||
            unwrappedMessage?.buttonsResponseMessage?.selectedButtonId ||
            unwrappedMessage?.templateButtonReplyMessage?.selectedId ||
            unwrappedMessage?.listResponseMessage?.singleSelectReply?.selectedRowId ||
            '';
        const normalizedText = text.toLowerCase();

        console.log(`[Chatbot] [CURARE] New message (type=${upsertType}, age=${ageSec}s, onlyReminder=${onlyAgendaReminder}) from ${senderJid} (raw: ${rawRemoteJid}) in ${remoteJid}: "${text}"`);

        const cleanText = normalizedText.trim().replace(/[.,!?;:]+$/, '');

        // Texto sin emojis (incluyendo ✅, ❌, etc.) y sin puntuación sobrante
        const textWithoutEmojis = cleanText
            .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE00}-\u{FE0F}]/gu, '')
            .trim();

        // Respuestas explícitas de recordatorio (opción A / B): nunca se bloquean por pausa humana si hay recordatorio pendiente
        const isExplicitConfirm =
            cleanText === 'a' ||
            cleanText === 'a.' ||
            cleanText === 'a)' ||
            cleanText === 'a-' ||
            cleanText === 'a:' ||
            cleanText === 'a;' ||
            cleanText === 'a✅' ||
            cleanText === '✅' ||
            cleanText === 'opcion a' ||
            cleanText === 'opción a' ||
            cleanText === 'letra a' ||
            textWithoutEmojis === 'a' ||
            textWithoutEmojis === 'opcion a' ||
            textWithoutEmojis === 'opción a' ||
            textWithoutEmojis === 'letra a' ||
            /^a\s*[-:.)]?\s*(confirmar|confirmo|cita)?$/i.test(textWithoutEmojis) ||
            /^(confirmar|confirmo)\s+cita$/i.test(textWithoutEmojis);

        const isExplicitCancel =
            cleanText === 'b' ||
            cleanText === 'b.' ||
            cleanText === 'b)' ||
            cleanText === 'b-' ||
            cleanText === 'b:' ||
            cleanText === 'b;' ||
            cleanText === 'b❌' ||
            cleanText === '❌' ||
            cleanText === 'opcion b' ||
            cleanText === 'opción b' ||
            cleanText === 'letra b' ||
            textWithoutEmojis === 'b' ||
            textWithoutEmojis === 'opcion b' ||
            textWithoutEmojis === 'opción b' ||
            textWithoutEmojis === 'letra b' ||
            /^b\s*[-:.)]?\s*(cancelar|cancelo|cita)?$/i.test(textWithoutEmojis) ||
            /^(cancelar|cancelo|anular)\s+cita$/i.test(textWithoutEmojis);

        const isConfirm =
            isExplicitConfirm ||
            /^(confirmar|confirmo|confirmado|confirmada)(\s+cita)?$/i.test(textWithoutEmojis) ||
            /^(si|sí|afirmativo|asistire|asistiré|si confirmo|sí confirmo|si voy|sí voy)(\s+cita)?$/i.test(textWithoutEmojis);

        const isCancel =
            isExplicitCancel ||
            /^(cancelar|cancelo|cancelado|cancelada|anular)(\s+cita)?$/i.test(textWithoutEmojis) ||
            /^(no|no puedo|no podre|no podré|no podre asistir|no podré asistir|no voy a poder|no asistire|no asistiré)(\s+cita)?$/i.test(textWithoutEmojis);

        // ─── PRIORIDAD 0: Verificar pausa por intervención humana reciente ────────────────
        let lastHumanTime: number | undefined;
        for (const key of jidVariants.keys) {
            const ts = session.humanInteractionTimestamps.get(key);
            if (ts && (!lastHumanTime || ts > lastHumanTime)) {
                lastHumanTime = ts;
            }
        }
        const isHumanPaused = Boolean(lastHumanTime && (Date.now() - lastHumanTime < 30 * 60 * 1000));

        // Si es un mensaje 'append' (cola/offline) o antiguo (>5 min), solo aceptamos respuestas EXPLÍCITAS A/B de recordatorio.
        if (onlyAgendaReminder && !isExplicitConfirm && !isExplicitCancel) {
            return;
        }

        // Si hay intervención humana activa, solo dejamos pasar respuestas EXPLÍCITAS A/B a recordatorios pendientes;
        // cualquier otro mensaje (hola, sí, no, preguntas) queda silenciado para no interrumpir al operador.
        if (isHumanPaused && !isExplicitConfirm && !isExplicitCancel) {
            console.log(`[Chatbot] [CURARE] Intervención humana activa para ${remoteJid} (hace ${Math.round((Date.now() - lastHumanTime!) / 1000)}s). El chatbot no responderá.`);
            return;
        }

        const effectiveConfirm = (isHumanPaused || onlyAgendaReminder) ? isExplicitConfirm : isConfirm;
        const effectiveCancel = (isHumanPaused || onlyAgendaReminder) ? isExplicitCancel : isCancel;

        // ─── PRIORIDAD 1: Sesiones de espera activas ─────
        let currentSession: any;
        for (const key of jidVariants.keys) {
            currentSession = session.userSessions.get(key);
            if (currentSession) break;
        }
        if (!currentSession && last8Digits && last8Digits.length >= 7) {
            for (const [key, val] of session.userSessions.entries()) {
                if (key.includes(last8Digits)) {
                    currentSession = val;
                    break;
                }
            }
        }

        // ─── FALLBACK DE BASE DE DATOS PARA RECORDATORIOS DE AGENDA ───
        // Si no se encontró sesión en memoria pero el paciente respondió con confirmación (A) o cancelación (B):
        if (!currentSession && (effectiveConfirm || effectiveCancel)) {
            console.log(`[Chatbot] [CURARE] Buscando cita pendiente con recordatorio en BD para remitente: ${senderJid}, teléfono: ${cleanPhonePart || phone}...`);
            try {
                let pacientes: any[] = [];
                if (cleanPhonePart && cleanPhonePart.length >= 7) {
                    pacientes = await this.pacientesService.findAllByCelular(cleanPhonePart);
                }
                if (pacientes.length === 0 && last8Digits && last8Digits.length >= 7) {
                    pacientes = await this.pacientesService.findAllByCelular(last8Digits);
                }

                if (pacientes.length > 0) {
                    const pacienteIds = pacientes.map((p: any) => p.id);
                    const citaPendiente = await this.agendaService.findLatestPendingByPacienteIds(pacienteIds);
                    if (citaPendiente) {
                        const pacCita = citaPendiente.paciente || pacientes.find((p: any) => p.id === citaPendiente.pacienteId);
                        console.log(`[Chatbot] [CURARE] Cita pendiente con recordatorio encontrada en BD (#${citaPendiente.id}) para paciente ${pacCita?.nombre || ''} ${pacCita?.paterno || ''} (ID #${citaPendiente.pacienteId}, coincidencias teléfono: ${pacienteIds.join(',')})`);
                        currentSession = {
                            type: 'waiting_agenda_response',
                            timestamp: citaPendiente.fechaRecordatorioEnviado ? new Date(citaPendiente.fechaRecordatorioEnviado).getTime() : Date.now(),
                            citaId: citaPendiente.id,
                        };
                    } else if (effectiveConfirm) {
                        const citaConfirmada = await this.agendaService.findLatestConfirmedByPacienteIds(pacienteIds);
                        if (citaConfirmada) {
                            const pacCita = citaConfirmada.paciente || pacientes.find((p: any) => p.id === citaConfirmada.pacienteId);
                            console.log(`[Chatbot] [CURARE] El paciente ${pacCita?.nombre || ''} (ID #${citaConfirmada.pacienteId}) ya tenía la cita #${citaConfirmada.id} confirmada.`);
                            await this.sendMessage(remoteJid, 'Su cita ya se encuentra confirmada. ¡Muchas gracias, le esperamos! 😊');
                            return;
                        }
                        console.log(`[Chatbot] [CURARE] Pacientes [${pacientes.map((p: any) => `${p.nombre}#${p.id}`).join(', ')}] respondieron confirmación pero ninguno tiene cita pendiente con recordatorio reciente (últimas 48h).`);
                    }
                } else {
                    console.log(`[Chatbot] [CURARE] No se encontró paciente en BD para teléfono "${cleanPhonePart || phone}" (raw: ${rawRemoteJid}).`);
                }
            } catch (dbErr) {
                console.error(`[Chatbot] [CURARE] Error buscando cita pendiente en BD:`, dbErr);
            }
        }

        if (currentSession && currentSession.type === 'waiting_agenda_response' && currentSession.citaId) {
            // Expirar si pasaron más de 48 horas desde que se envió el recordatorio
            if (Date.now() - currentSession.timestamp > 48 * 60 * 60 * 1000) {
                for (const key of jidVariants.keys) {
                    this.clearUserSession(session, key, true);
                }
            } else {
                if (effectiveConfirm) {
                    try {
                        await this.agendaService.update(currentSession.citaId, { estado: 'confirmado' } as any);
                        await this.sendMessage(remoteJid, '¡Muchas gracias! Su cita ha sido confirmada satisfactoriamente. ✅');
                        console.log(`[Chatbot] [CURARE] Cita #${currentSession.citaId} confirmada exitosamente.`);
                    } catch (err) {
                        console.error(`[Chatbot] [CURARE] Error al confirmar cita #${currentSession.citaId}:`, err);
                        await this.sendMessage(remoteJid, 'Ocurrió un error al confirmar su cita. Por favor, contáctenos directamente.');
                    }
                    for (const key of jidVariants.keys) {
                        this.clearUserSession(session, key, true);
                    }
                    return;
                } else if (effectiveCancel) {
                    try {
                        await this.agendaService.update(currentSession.citaId, { estado: 'cancelado' } as any);
                        await this.sendMessage(remoteJid, 'Por favor, comuníquese con el Consultorio para agendar su cita en otra fecha y horario.');
                        console.log(`[Chatbot] [CURARE] Cita #${currentSession.citaId} cancelada por el paciente.`);
                    } catch (err) {
                        console.error(`[Chatbot] [CURARE] Error al cancelar cita #${currentSession.citaId}:`, err);
                    }
                    for (const key of jidVariants.keys) {
                        this.clearUserSession(session, key, true);
                    }
                    return;
                } else {
                    // El paciente escribió un mensaje libre (ej. saludo o pregunta).
                    // NO destruimos la sesión para permitir que si luego responde 'A' aún se confirme.
                    console.log(`[Chatbot] [CURARE] Mensaje no interpretado como A ni B en waiting_agenda_response: "${cleanText}"`);
                }
            }
        }

        // Si era solo para recordatorio ('append' o antiguo >5 min) o había intervención humana activa sin coincidencia, no activar intents generales
        if (onlyAgendaReminder || isHumanPaused) {
            console.log(`[Chatbot] [CURARE] Omitiendo intents generales para ${remoteJid} (onlyAgendaReminder=${onlyAgendaReminder}, isHumanPaused=${isHumanPaused}).`);
            return;
        }

        // ─── PRIORIDAD 2: Detener si es un grupo ──────────────────────────────────
        if (isGroup) return;

        // ─── PRIORIDAD 3: Intents y lógica regular ────────────────────────────────
        const intents = await this.intentosService.findAllActive();
        let matchedIntent: ChatbotIntento | null = null;
        let bestMatchKeyword = '';

        for (const intent of intents) {
            const keywords = intent.keywords.toLowerCase().split(',').map(k => k.trim());
            const matchedKeyword = keywords.find(k => {
                const safeK = k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
                const regex = new RegExp(`\\b${safeK}\\b`, 'i');
                return regex.test(normalizedText);
            });

            if (matchedKeyword && matchedKeyword.length > bestMatchKeyword.length) {
                bestMatchKeyword = matchedKeyword;
                matchedIntent = intent;
            }
        }

        let actor: any = null;
        let isDoctor = false;

        const phoneVariations = [
            phone,
            phone.startsWith('591') ? phone.substring(3) : '591' + phone,
            '+' + phone,
            phone.startsWith('591') ? '+' + phone : '+591' + phone
        ];

        if (matchedIntent?.target === 'USUARIO') {
            for (const p of phoneVariations) {
                actor = await this.doctorsService.findByCelular(p);
                if (actor) { isDoctor = true; break; }
            }
            if (!actor) {
                for (const p of phoneVariations) {
                    actor = await this.personalService.findByCelular(p);
                    if (actor) break;
                }
            }
            if (!actor) {
                return;
            }
        } else {
            for (const p of phoneVariations) {
                actor = await this.pacientesService.findByCelular(p);
                if (actor) break;
            }
        }

        const menuSession = session.userSessions.get(remoteJid);
        const options = ['1', '2', '3', '4'];
        const currentOption = normalizedText.trim();
        const isOption = options.includes(currentOption);
        const isSessionValid = menuSession && (Date.now() - menuSession.timestamp < 300000);

        if (isOption && isSessionValid && menuSession.type) {
            await this.handleMenuOption(remoteJid, currentOption, actor, menuSession.type);
            return;
        }

        if (matchedIntent) {
            try {
                switch (matchedIntent.action) {
                    case 'MENU_PRINCIPAL' as any:
                        if (actor) {
                            await this.sendSubmenuRegistered(remoteJid, actor);
                        } else {
                            await this.sendSubmenuNew(remoteJid);
                        }
                        break;
                    case 'CONSULTAR_CITA_HOY':
                        if (isDoctor) {
                            await this.checkDoctorAppointmentsToday(actor, remoteJid);
                        }
                        break;

                    case 'CONSULTAR_INVENTARIO' as any:
                        await this.handleConsultarInventario(remoteJid, normalizedText);
                        break;
                    default:
                        break;
                }
            } catch (error) {
                console.error('[Chatbot] Error in matchedIntent:', error);
            }
        }
    }

    async sendMenu(remoteJid: string) {
        const session = this.getSession();
        const message = `¡Hola! 👋 Te damos la bienvenida al Consultorio Dental CURARE. \n\n` +
            `*Menú:*\n` +
            `*1* Ya soy paciente del consultorio\n` +
            `*2* Es mi primera vez aquí / Soy nuevo paciente\n` +
            `*3* Urgencia\n\n` +
            `Por favor, responde con el número de la opción que desees.\n` +
            `📌 Guarda nuestro número.`;

        await this.sendMessage(remoteJid, message);
        session.userSessions.set(remoteJid, { type: 'root_menu', timestamp: Date.now() });
    }

    async sendSubmenuRegistered(remoteJid: string, actor: any) {
        const session = this.getSession();
        const nombre = actor ? `${actor.nombre || ''} ${actor.paterno || ''}`.trim() : 'estimado paciente';
        const message = `¡Qué gusto atenderte de nuevo ${nombre}! 😊 ¿En qué te podemos ayudar?\n\n` +
            `*Menú:*\n` +
            `*1* 🗓️ Agendar o reprogramar mi cita\n` +
            `*2* 🦷 Consultar sobre mi tratamiento actual\n` +
            `*3* 💳 Consultar mi estado de cuentas\n` +
            `*4* 📅 Consultar mis citas programadas\n\n` +
            `Por favor, responde con el número de la opción elegida.`;

        await this.sendMessage(remoteJid, message);
        session.userSessions.set(remoteJid, { type: 'submenu_registered', timestamp: Date.now() });
    }

    async sendSubmenuNew(remoteJid: string) {
        const session = this.getSession();
        const message = `¡Bienvenido a CURARE CENTRO DENTAL! 🦷 Nos encantará cuidar de tu salud bucodental. ¿En qué te podemos ayudar?\n\n` +
            `*Menú:*\n` +
            `*1* 📍 Dirección y ubicación del consultorio\n` +
            `*2* 🕒 Horarios de atención\n` +
            `*3* 📝 Agendar mi primera consulta\n\n` +
            `Por favor, responde con el número de la opción elegida.`;

        await this.sendMessage(remoteJid, message);
        session.userSessions.set(remoteJid, { type: 'submenu_new', timestamp: Date.now() });
    }

    async handleMenuOption(remoteJid: string, option: string, actor: any, sessionType: string) {
        const session = this.getSession();

        if (sessionType === 'root_menu') {
            if (option === '1') {
                if (actor) {
                    await this.sendSubmenuRegistered(remoteJid, actor);
                } else {
                    await this.sendMessage(remoteJid, 'No encontramos tu número registrado como paciente en nuestro sistema. Sin embargo, con gusto podemos agendar tu cita.');
                    await this.sendSubmenuNew(remoteJid);
                }
            } else if (option === '2') {
                await this.sendSubmenuNew(remoteJid);
            } else if (option === '3') {
                await this.sendMessage(remoteJid, '🚨 *Atención de Urgencia:* Si tienes un dolor intenso o una emergencia dental, por favor llámanos directamente o visítanos inmediatamente.');
                session.userSessions.delete(remoteJid);
            }
        } else if (sessionType === 'submenu_registered') {
            if (option === '1') {
                await this.sendMessage(remoteJid, 'Para agendar o reprogramar tu cita, comunícate con recepción o déjanos el día y hora que prefieres y te responderemos a la brevedad.');
            } else if (option === '2') {
                await this.sendMessage(remoteJid, 'Un asistente o doctor revisará tu tratamiento y te responderá en breve.');
            } else if (option === '3') {
                if (actor) {
                    await this.sendEstadoCuentasPdfs(remoteJid, actor);
                }
            } else if (option === '4') {
                if (actor) {
                    await this.checkAppointments(actor, remoteJid);
                }
            }
            session.userSessions.delete(remoteJid);
        } else if (sessionType === 'submenu_new') {
            if (option === '1') {
                const cds = await this.datosCentroDentalService.findAll();
                const cd = cds && cds.length > 0 ? cds[0] : null;
                if (cd) {
                    if (cd.direccion) {
                        await this.sendMessage(remoteJid, cd.direccion);
                    }
                    if (cd.latitud && cd.longitud) {
                        try {
                            await session.sock.sendMessage(remoteJid, {
                                location: {
                                    degreesLatitude: Number(cd.latitud),
                                    degreesLongitude: Number(cd.longitud),
                                }
                            });
                        } catch (e) {
                            console.error('[Chatbot] Error enviando ubicación:', e);
                        }
                    } else {
                        await this.sendMessage(remoteJid, '📍 Nos encontramos en la clínica. Te esperamos.');
                    }
                } else {
                    await this.sendMessage(remoteJid, '📍 Nos encontramos en la clínica. Te esperamos.');
                }
            } else if (option === '2') {
                const cds = await this.datosCentroDentalService.findAll();
                const cd = cds && cds.length > 0 ? cds[0] : null;
                if (cd && cd.horarios) {
                    await this.sendMessage(remoteJid, cd.horarios);
                } else {
                    await this.sendMessage(remoteJid, '🕒 Nuestro horario de atención es de Lunes a Viernes.');
                }
            } else if (option === '3') {
                await this.sendMessage(remoteJid, 'Por favor déjanos tu nombre completo y el motivo de consulta para agendar tu primera cita.');
            }
            session.userSessions.delete(remoteJid);
        }
    }

    async sendEstadoCuentasPdfs(remoteJid: string, paciente: any): Promise<void> {
        const proformas = await this.proformasService.findAllByPaciente(paciente.id);
        const pagos = await this.pagosService.findAllByPaciente(paciente.id);
        const historia = await this.historiaClinicaService.findAllByPaciente(paciente.id);

        if (!proformas || proformas.length === 0) {
            await this.sendMessage(remoteJid, "No tiene presupuestos registrados en el sistema / .");
            return;
        }

        const proformaGroups = proformas.map(p => {
            const h = historia.filter((hist: any) => hist.proformaId === p.id);
            const pg = pagos.filter((pago: any) => pago.proformaId === p.id);
            
            const rawFilteredH = h.filter((hist: any) => isBillableHistoria(hist));
            const deduplicatedH = deduplicateHistoria(rawFilteredH);
            
            const totalEjecutado = deduplicatedH.reduce((acc, curr) => acc + Number(curr.precio || 0), 0);
            
            const totalPagado = pg.reduce((acc, curr) => acc + Number(curr.monto || 0), 0);
            const diff = totalEjecutado - totalPagado;
            const saldoPendiente = diff > 0 ? diff : 0;

            return {
                proforma: p,
                historias: deduplicateHistoria(h),
                pagos: pg,
                totalEjecutado,
                totalPagado,
                saldoPendiente
            };
        });

        // Send a PDF for each proforma independently
        for (const group of proformaGroups) {
            try {
                const pdfBuffer = await this.pdfService.generateEstadoCuentaPdf(paciente, [group]);
                const base64 = pdfBuffer.toString('base64');
                await this.sendPdf(remoteJid, base64, `Estado_Cuenta_Plan_${group.proforma.numero || group.proforma.id}.pdf`);
            } catch (err) {
                console.error('[Chatbot] Error generating PDF for proforma:', group.proforma.id, err);
            }
        }

        // Send QR
        try {
            const cds = await this.datosCentroDentalService.findAll();
            const cd = cds && cds.length > 0 ? cds[0] : null;
            if (cd && cd.qr) {
                await this.sendMedia(remoteJid, cd.qr, 'Aquí le compartimos nuestro código QR para transferencias.');
            }
        } catch (err) {
            console.error('[Chatbot] Error sending QR:', err);
        }
    }

    async checkAppointments(paciente: any, remoteJid: string) {
        const appointments = await this.agendaService.findAllByPaciente(paciente.id);
        const today = new Date();
        today.setHours(0, 0, 0, 0);

        const futureAppointments = appointments.filter(a => {
            const [year, month, day] = a.fecha.toString().split('-').map(Number);
            const appDateObj = new Date(year, month - 1, day);
            return appDateObj >= today;
        });

        if (futureAppointments.length > 0) {
            const replies = futureAppointments.map(app => {
                const timeParts = app.hora.split(':');
                const timeFormatted = timeParts.length >= 2 ? `${timeParts[0]}:${timeParts[1]}` : app.hora;
                const dateParts = app.fecha.toString().split('-');
                let dateFormatted = app.fecha;
                if (dateParts.length === 3) {
                    dateFormatted = `${dateParts[2]}/${dateParts[1]}/${dateParts[0]}`; // dd/mm/aaaa
                }
                return `📅 ${dateFormatted} 🕒 ${timeFormatted}`;
            });

            const reply = `Estimado(a) ${paciente.nombre}, tiene las siguientes citas programadas:\n\n${replies.join('\n')}`;
            await this.sendMessage(remoteJid, reply);
        } else {
            const reply = `Estimado(a) ${paciente.nombre}, no encontramos citas futuras agendadas.`;
            await this.sendMessage(remoteJid, reply);
        }
    }

    async checkDoctorAppointmentsToday(doctor: any, remoteJid: string) {
        const appointments = await this.agendaService.findAllByDoctor(doctor.id);

        const today = new Date();
        const year = today.getFullYear();
        const month = String(today.getMonth() + 1).padStart(2, '0');
        const day = String(today.getDate()).padStart(2, '0');
        const todayStr = `${year}-${month}-${day}`;

        const todayAppointments = appointments.filter(a => a.fecha === todayStr && a.estado === 'confirmado');

        if (todayAppointments.length > 0) {
            const replies = todayAppointments.map(app => {
                const timeParts = app.hora.split(':');
                const timeFormatted = timeParts.length >= 2 ? `${timeParts[0]}:${timeParts[1]}` : app.hora;
                const pacienteName = app.paciente ? `${app.paciente.nombre} ${app.paciente.paterno}` : 'Paciente sin nombre';
                return `📅 ${app.fecha} 🕒 ${timeFormatted}\n👤 ${pacienteName}\n📝 ${app.tratamiento || 'Consulta'}`;
            });
            const reply = `Dr. ${doctor.paterno}, sus citas para HOY:\n\n${replies.join('\n\n')}`;
            await this.sendMessage(remoteJid, reply);
        }
    }

    async sendBirthdayGreeting(pacienteId: number) {
        if (this.sendingBirthdayIds.has(pacienteId)) {
            throw new BadRequestException('Ya se está procesando el envío de felicitación para este paciente.');
        }
        this.sendingBirthdayIds.add(pacienteId);

        try {
            const paciente = await this.pacientesService.findOne(pacienteId);
            if (!paciente) {
                throw new NotFoundException('Paciente no encontrado');
            }

            const currentYear = new Date().getFullYear();
            if (paciente.fecha_felicitacion_cumpleanos) {
                const envioYear = new Date(paciente.fecha_felicitacion_cumpleanos).getFullYear();
                if (envioYear === currentYear) {
                    throw new BadRequestException('El paciente ya recibió la felicitación de cumpleaños este año');
                }
            }

            let rawPhone = (paciente as any).telefono_celular || paciente.celular || paciente.telefono;
            let celular = rawPhone?.replace(/\D/g, '');
            if (!celular) {
                throw new BadRequestException('El paciente no tiene número de celular registrado');
            }

            if (!celular.startsWith('591') && celular.length === 8) {
                celular = `591${celular}`;
            }
            const jid = `${celular}@s.whatsapp.net`;
            const primerNombre = (paciente.nombre || '').trim();
            const text = `¡Feliz cumpleaños ${primerNombre}!\n\nTodo el equipo de Curare Centro Dental le enviamos nuestros mejores deseos, que tenga un día hermoso.\nGracias por confiar en nosotros para cuidar su sonrisa.\nQue este nuevo año de vida esté lleno de salud, alegría y razones para seguir sonriendo.`;

            let imageBuffer: Buffer | null = null;
            const possibleDirs = [
                path.join(process.cwd(), 'uploads'),
                path.join(process.cwd(), 'backend', 'uploads'),
                path.join(__dirname, '..', '..', 'uploads'),
                path.join(__dirname, '..', 'uploads'),
                path.join(__dirname, 'uploads'),
            ];
            const candidateNames = ['cumpleanos.jpeg', 'cumpleanos.jpg', 'cumpleanos.png', 'cumpleanos.webp'];

            for (const dir of possibleDirs) {
                for (const cand of candidateNames) {
                    const p = path.join(dir, cand);
                    if (fs.existsSync(p)) {
                        imageBuffer = fs.readFileSync(p);
                        console.log(`[Chatbot] Imagen de cumpleaños cargada desde archivo de disco: ${p}`);
                        break;
                    }
                }
                if (imageBuffer) break;
            }

            if (!imageBuffer && BIRTHDAY_IMAGE_BASE64) {
                console.log(`[Chatbot] Imagen de cumpleaños cargada desde asset embebido en código`);
                imageBuffer = Buffer.from(BIRTHDAY_IMAGE_BASE64, 'base64');
            }

            try {
                if (imageBuffer) {
                    console.log(`[Chatbot] Enviando imagen de cumpleaños (${imageBuffer.length} bytes) con caption a ${jid}`);
                    await this.sendMessage(jid, {
                        image: imageBuffer,
                        caption: text,
                        mimetype: 'image/jpeg'
                    });
                } else {
                    console.warn(`[Chatbot] No se pudo obtener buffer de imagen de cumpleaños, enviando texto`);
                    await this.sendMessage(jid, text);
                }
            } catch (error) {
                console.error(`[Chatbot] Error enviando imagen de cumpleaños, reintentando como texto:`, error);
                try {
                    await this.sendMessage(jid, text);
                } catch (fallbackErr: any) {
                    console.error(`[Chatbot] Error enviando texto de cumpleaños fallback:`, fallbackErr);
                    throw new BadRequestException(fallbackErr?.message || 'Error al enviar mensaje por WhatsApp');
                }
            }

            // Registrar la fecha de envío en la BD para evitar duplicados
            try {
                await this.pacientesService.updateFechaFelicitacion(pacienteId, new Date());
            } catch (dbError) {
                console.error(`[Chatbot] Error al registrar fecha de felicitación en base de datos:`, dbError);
                // Si el mensaje de WhatsApp ya se envió exitosamente, no interrumpimos la respuesta exitosa
            }

            return { success: true, message: 'Felicitación enviada exitosamente' };
        } finally {
            this.sendingBirthdayIds.delete(pacienteId);
        }
    }

    async sendMessage(jid: string, content: string | any) {
        const session = this.getSession();
        if (session.status !== 'connected' || !session.sock) {
            console.warn(`[Chatbot] [CURARE] Cannot send message to ${jid}: Not connected (status: ${session.status})`);
            throw new BadRequestException('El chatbot no está conectado a WhatsApp');
        }

        try {
            await session.sock.sendPresenceUpdate('composing', jid);
            const delayMs = Math.floor(Math.random() * 5000) + 3000;
            await new Promise(resolve => setTimeout(resolve, delayMs));
            await session.sock.sendPresenceUpdate('paused', jid);

            // Pre-generar y registrar el messageId ANTES de enviar para evitar condición de carrera con messages.upsert (fromMe)
            const preGeneratedId = generateMessageIDV2(session.sock?.user?.id);
            this.registerBotMessageId(session, preGeneratedId);

            let sentResult: any;
            if (typeof content === 'string') {
                sentResult = await session.sock.sendMessage(jid, { text: content }, { messageId: preGeneratedId });
            } else {
                sentResult = await session.sock.sendMessage(jid, content, { messageId: preGeneratedId });
            }

            const sentMsgId = sentResult?.key?.id;
            if (sentMsgId && sentMsgId !== preGeneratedId) {
                this.registerBotMessageId(session, sentMsgId);
            }

            return sentResult;
        } catch (error) {
            console.error(`[Chatbot] [CURARE] Error sending message:`, error);
            throw error;
        }
    }

    async sendPdf(jid: string, base64: string, fileName: string, caption?: string) {
        const buffer = Buffer.from(base64, 'base64');
        await this.sendMessage(jid, {
            document: buffer,
            mimetype: 'application/pdf',
            fileName: fileName,
            caption: caption || ''
        });
    }

    async sendMedia(jid: string, filename: string, caption?: string) {
        const session = this.getSession();
        if (session.status !== 'connected' || !session.sock) {
            throw new Error('El chatbot no está conectado a WhatsApp');
        }

        const possibleDirs = [
            path.join(process.cwd(), 'uploads'),
            path.join(process.cwd(), 'backend', 'uploads'),
            path.join(__dirname, '..', '..', 'uploads'),
            path.join(__dirname, '..', 'uploads'),
            path.join(__dirname, 'uploads'),
        ];

        let foundPath: string | null = null;
        const baseNameWithoutExt = filename.replace(/\.[^/.]+$/, '');
        const ext = path.extname(filename).toLowerCase();
        const candidateNames = [
            filename,
            `${baseNameWithoutExt}.jpeg`,
            `${baseNameWithoutExt}.jpg`,
            `${baseNameWithoutExt}.png`,
            `${baseNameWithoutExt}.webp`
        ];

        for (const dir of possibleDirs) {
            for (const cand of candidateNames) {
                const p = path.join(dir, cand);
                if (fs.existsSync(p)) {
                    foundPath = p;
                    break;
                }
            }
            if (foundPath) break;
        }

        if (!foundPath) {
            if (filename.toLowerCase().includes('cumplean') && BIRTHDAY_IMAGE_BASE64) {
                console.log(`[Chatbot] sendMedia: Usando asset embebido para ${filename}`);
                const buffer = Buffer.from(BIRTHDAY_IMAGE_BASE64, 'base64');
                await this.sendMessage(jid, {
                    image: buffer,
                    caption: caption || '',
                    mimetype: 'image/jpeg'
                });
                return;
            }
            throw new Error(`El archivo ${filename} no fue encontrado en el servidor.`);
        }

        const buffer = fs.readFileSync(foundPath);
        const resolvedExt = path.extname(foundPath).toLowerCase();

        if (['.jpg', '.jpeg', '.png', '.webp'].includes(resolvedExt)) {
            await this.sendMessage(jid, {
                image: buffer,
                caption: caption || '',
                mimetype: 'image/jpeg'
            });
        } else {
            let mimetype = 'application/pdf';
            if (resolvedExt === '.doc' || resolvedExt === '.docx') mimetype = 'application/msword';

            await this.sendMessage(jid, {
                document: buffer,
                mimetype,
                fileName: path.basename(foundPath),
                caption: caption || ''
            });
        }
    }

    async sendAgendaPoll(jid: string, pollName: string, options: string[], citaId: number) {
        const session = this.getSession();
        if (session.status !== 'connected' || !session.sock) {
            console.warn(`[Chatbot] [CURARE] Cannot send poll to ${jid}: Not connected`);
            throw new Error('El chatbot no está conectado a WhatsApp');
        }

        try {
            await session.sock.sendPresenceUpdate('composing', jid);
            const delayMs = Math.floor(Math.random() * 5000) + 3000;
            await new Promise(resolve => setTimeout(resolve, delayMs));
            await session.sock.sendPresenceUpdate('paused', jid);

            const preGeneratedId = generateMessageIDV2(session.sock?.user?.id);
            this.registerBotMessageId(session, preGeneratedId);

            const msg = await session.sock.sendMessage(jid, {
                poll: {
                    name: pollName,
                    values: options,
                    selectableCount: 1
                }
            }, { messageId: preGeneratedId });
            const pollMsgId = msg?.key?.id || preGeneratedId;
            if (pollMsgId) {
                this.registerBotMessageId(session, pollMsgId);
                session.pollStore.set(pollMsgId, { message: msg.message, citaId });
            }
            return msg;
        } catch (error) {
            console.error(`[Chatbot] [CURARE] Error sending poll:`, error);
            throw error;
        }
    }

    async sendAgendaMenu(jid: string, mensajeTexto: string, citaId: number): Promise<void> {
        const session = this.getSession();
        if (session.status !== 'connected' || !session.sock) {
            throw new Error('El chatbot no está conectado a WhatsApp');
        }
        const sentResult = await this.sendMessage(jid, mensajeTexto);

        const variants = await this.resolveJidVariants(session, jid, sentResult?.key?.remoteJid);

        const sessionData = {
            type: 'waiting_agenda_response' as any,
            timestamp: Date.now(),
            citaId,
        };

        // Limpiar cualquier pausa por intervención humana en todas las variantes (PN, LID, dígitos)
        for (const key of variants.keys) {
            session.humanInteractionTimestamps.delete(key);
            session.userSessions.set(key, sessionData);
        }

        console.log(`[Chatbot] [CURARE] Recordatorio registrado para cita #${citaId} (PN: ${variants.pnJid || jid}, LID: ${variants.lidJid || 'N/A'}, digits: ${variants.cleanPhone}, last8: ${variants.last8})`);
    }

    async handleAgendaPollResponse(selectedOption: string, citaId: number, remoteJid: string) {
        if (selectedOption.includes('Confirmar')) {
            await this.agendaService.update(citaId, { estado: 'confirmado' } as any);
            await this.sendMessage(remoteJid, "¡Gracias! Tu cita ha sido confirmada satisfactoriamente.");
        } else if (selectedOption.includes('Cancelar')) {
            try {
                await this.agendaService.update(citaId, { estado: 'cancelado' } as any);
                await this.sendMessage(remoteJid, 'Por favor, comuníquese con el Consultorio para agendar su cita en otra fecha y horario');
            } catch (err) {}
        }
    }

    getStatus() {
        const session = this.getSession();
        return {
            status: session.status,
            qr: session.qrCode
        };
    }

    async disconnect() {
        const session = this.getSession();
        session.intentionalDisconnect = true;
        session.reconnectAttempts = 0;

        if (session.initializationTimeout) {
            clearTimeout(session.initializationTimeout);
            session.initializationTimeout = null;
        }
        if (session.reconnectTimeout) {
            clearTimeout(session.reconnectTimeout);
            session.reconnectTimeout = null;
        }

        this.cleanupSocket(session);
        session.status = 'disconnected';
        session.qrCode = null;
        session.initializationStartTime = null;
    }

    async resetSession() {
        await this.disconnect();
        await new Promise(resolve => setTimeout(resolve, 1000));

        const session = this.getSession();
        session.status = 'disconnected';
        session.qrCode = null;

        await this.whatsappSessionRepository.clear();
        console.log(`[Chatbot] Deleted database sessions for CURARE`);
    }

    private async handleConsultarInventario(remoteJid: string, text: string) {
        const keywords = ['cuanto', 'cuantos', 'hay', 'stock', 'existencia', 'inventario', 'de'];
        let itemName = text;

        keywords.forEach(k => {
            const regex = new RegExp(`\\b${k}\\b`, 'gi');
            itemName = itemName.replace(regex, '');
        });

        itemName = itemName.replace(/[?¿!]/g, '').trim();

        if (!itemName) {
            await this.sendMessage(remoteJid, 'Por favor, dime qué producto deseas consultar. Ejemplo: "¿Cuánto algodón hay?"');
            return;
        }

        const result = await this.inventarioService.findAll(itemName, 1, 5);

        if (result.data.length === 0) {
            await this.sendMessage(remoteJid, `Lo siento, no encontré productos que coincidan con "${itemName}" en el inventario.`);
        } else if (result.data.length === 1) {
            const item = result.data[0];
            await this.sendMessage(remoteJid, `*Inventario:* ${item.descripcion}\n` +
                `- Cantidad existente: ${item.cantidad_existente}\n` +
                `- Stock mínimo: ${item.stock_minimo}`);
        } else {
            let reply = `Encontré varios resultados para "${itemName}":\n\n`;
            result.data.forEach(item => {
                reply += `*${item.descripcion}*\n- Existencia: ${item.cantidad_existente} | Mínimo: ${item.stock_minimo}\n\n`;
            });
            reply += `Por favor, intenta ser más específico si no ves el producto que buscas.`;
            await this.sendMessage(remoteJid, reply);
        }
    }
}
