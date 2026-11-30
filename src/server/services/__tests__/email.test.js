/**
 * Tests de l'envoi par l'API HTTPS de Brevo : sur l'offre gratuite de Render, les ports SMTP
 * sortants (25, 465, 587) sont bloqués, donc nodemailer ne peut plus rien envoyer en
 * production. Dès que BREVO_API_KEY est définie, le SMTP ne doit même pas être configuré.
 */
jest.mock('../../config', () => ({
    config: {
        brevoApiKey: 'cle-de-test',
        emailFrom: 'Cachetify <contact@exemple.com>',
        frontendUrl: 'https://cachetify.onrender.com',
        smtp: {},
    },
}));
jest.mock('../../utils/logger', () => ({ info: jest.fn(), error: jest.fn(), warn: jest.fn() }));
jest.mock('nodemailer', () => ({ createTransport: jest.fn() }));

const nodemailer = require('nodemailer');
const emailService = require('../email');

const originalFetch = global.fetch;

afterEach(() => {
    jest.clearAllMocks();
    global.fetch = originalFetch;
});

describe('EmailService avec Brevo', () => {
    it("ne crée aucun transport SMTP quand BREVO_API_KEY est définie", () => {
        expect(nodemailer.createTransport).not.toHaveBeenCalled();
    });

    it("envoie le courriel à l'API Brevo avec la clé, l'expéditeur et le contenu", async () => {
        global.fetch = jest.fn().mockResolvedValue({ ok: true });

        await emailService.sendEmail('client@exemple.com', 'Sujet', '<p>Bonjour</p>');

        expect(global.fetch).toHaveBeenCalledTimes(1);
        const [url, options] = global.fetch.mock.calls[0];
        expect(url).toBe('https://api.brevo.com/v3/smtp/email');
        expect(options.headers['api-key']).toBe('cle-de-test');
        expect(JSON.parse(options.body)).toEqual({
            sender: { name: 'Cachetify', email: 'contact@exemple.com' },
            to: [{ email: 'client@exemple.com' }],
            subject: 'Sujet',
            htmlContent: '<p>Bonjour</p>',
            textContent: 'Bonjour',
        });
    });

    it("lève une erreur quand Brevo refuse l'envoi", async () => {
        global.fetch = jest.fn().mockResolvedValue({ ok: false, status: 401, text: async () => 'Key not found' });

        await expect(emailService.sendEmail('client@exemple.com', 'Sujet', '<p>Bonjour</p>'))
            .rejects.toThrow('Failed to send email');
    });

    it('accepte une adresse seule dans EMAIL_FROM', () => {
        expect(emailService.parseSender('contact@exemple.com'))
            .toEqual({ name: 'Cachetify', email: 'contact@exemple.com' });
    });
});
