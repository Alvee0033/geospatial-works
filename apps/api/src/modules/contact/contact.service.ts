import { BadRequestException, Injectable, InternalServerErrorException, Logger, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import * as fs from 'fs';
import { basename, join } from 'path';
import { ContactInquiry, InquiryStatus } from '../../entities/contact-inquiry.entity';
import { PageSection } from '../../entities/page-section.entity';
import { TeamMember } from '../../entities/team-member.entity';
import { CreateInquiryDto } from './dto/contact.dto';
import { buildTeamMemberCvPdf } from './cv-pdf.util';
import { uploadDir } from '../media/media.controller';

@Injectable()
export class ContactService {
  private readonly logger = new Logger(ContactService.name);
  constructor(
    @InjectRepository(ContactInquiry)
    private readonly inquiryRepository: Repository<ContactInquiry>,
    @InjectRepository(PageSection)
    private readonly pageSectionRepository: Repository<PageSection>,
    @InjectRepository(TeamMember)
    private readonly teamMemberRepository: Repository<TeamMember>,
  ) {}

  async createInquiry(dto: CreateInquiryDto): Promise<ContactInquiry> {
    const inquiry = this.inquiryRepository.create(dto);
    const saved = await this.inquiryRepository.save(inquiry);
    void this.sendInquiryEmails(saved).catch((error: unknown) => {
      this.logger.error(`Email notification failed for inquiry ${saved.id}`, error instanceof Error ? error.stack : String(error));
    });
    return saved;
  }

  private async sendInquiryEmails(inquiry: ContactInquiry): Promise<void> {
    const apiKey = process.env.RESEND_API_KEY;
    if (!apiKey) return;

    const contactSection =
      (await this.pageSectionRepository
        .findOne({ where: { pageKey: 'contact', sectionKey: 'contact_info' } })
        .catch(() => null)) ||
      (await this.pageSectionRepository
        .findOne({ where: { pageKey: 'contact', sectionKey: 'office' } })
        .catch(() => null));
    const content = (contactSection?.content || {}) as Record<string, any>;

    const rawSender = String(content.senderEmail || '').trim();
    const from = rawSender
      ? rawSender.includes('<')
        ? rawSender
        : `Geospatial Works <${rawSender}>`
      : process.env.RESEND_FROM || process.env.EMAIL_FROM || 'Geospatial Works <noreply@geospatialworks.com.bd>';

    const isCvRequest = /^CV request\b/i.test(inquiry.serviceType || '');
    const requestedMember = isCvRequest
      ? inquiry.serviceType?.match(/^CV request:\s*(.+)$/i)?.[1] ||
        inquiry.message.match(/^CV request for (.+?)\. Organization:/)?.[1] ||
        'a team member'
      : '';
    const notifyTo = String(
      (isCvRequest
        ? content.cvRequestEmail || content.emailCareers
        : content.emailInquiries || content.email) ||
        content.cvRequestEmail ||
        content.email ||
        process.env.ADMIN_NOTIFY_EMAIL ||
        'admin@geospatialworks.com.bd',
    ).trim();

    const escapeHtml = (value: string) => value.replace(/[&<>"']/g, (character) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
    })[character] || character);

    const send = async (to: string, subject: string, html: string, replyTo?: string) => {
      const response = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ from, to: [to], subject, html, ...(replyTo ? { reply_to: replyTo } : {}) }),
        signal: AbortSignal.timeout(10000),
      });
      if (!response.ok) throw new Error(`Email provider returned HTTP ${response.status}`);
    };

    const notificationSubject = isCvRequest
      ? `CV request for ${requestedMember} — ${inquiry.fullName}`
      : `[${inquiry.serviceType || 'Inquiry'}] from ${inquiry.fullName}`;
    const notificationHtml = isCvRequest
      ? `<div style="font-family:Arial,sans-serif;max-width:600px;margin:auto;color:#12284b"><div style="border-top:5px solid #ec2d31;padding:24px;border-radius:8px;background:#f5f8fc"><p style="font-size:12px;font-weight:bold;letter-spacing:.12em;color:#2865ba">GEOSPATIAL WORKS · CV REQUEST</p><h1 style="font-size:24px;line-height:1.25;margin:12px 0">${escapeHtml(requestedMember)}</h1><p style="margin:0 0 20px">${escapeHtml(inquiry.fullName)} requested this team member’s CV.</p><table style="width:100%;border-collapse:collapse;font-size:14px"><tr><td style="padding:8px 0;color:#52627a">Requester</td><td>${escapeHtml(inquiry.fullName)}</td></tr><tr><td style="padding:8px 0;color:#52627a">Email</td><td>${escapeHtml(inquiry.email)}</td></tr><tr><td style="padding:8px 0;color:#52627a">Phone</td><td>${escapeHtml(inquiry.phone || 'Not provided')}</td></tr></table><div style="background:white;padding:16px;margin-top:20px;border-radius:8px;white-space:pre-wrap">${escapeHtml(inquiry.message)}</div><p style="font-size:13px;margin-top:20px">Reply to this email and attach the requested CV. Your reply will go to ${escapeHtml(inquiry.email)}.</p></div></div>`
      : `<p><strong>Name:</strong> ${escapeHtml(inquiry.fullName)}</p><p><strong>Email:</strong> ${escapeHtml(inquiry.email)}</p><p><strong>Phone:</strong> ${escapeHtml(inquiry.phone || '—')}</p><p><strong>Type:</strong> ${escapeHtml(inquiry.serviceType || 'General')}</p><p><strong>Message:</strong><br/>${escapeHtml(inquiry.message).replace(/\n/g, '<br/>')}</p>`;

    await Promise.all([
      send(
        notifyTo,
        notificationSubject,
        notificationHtml,
        inquiry.email,
      ),
      send(
        inquiry.email,
        `Request received — Geospatial Works`,
        `<p>Dear ${escapeHtml(inquiry.fullName)},</p><p>Thank you for contacting Geospatial Works regarding <strong>${escapeHtml(inquiry.serviceType || 'your inquiry')}</strong>. Our team has received your request and will respond shortly.</p><p>Best regards,<br/>Geospatial Works Bangladesh</p>`,
      ),
    ]);
  }

  async getAllInquiries(): Promise<ContactInquiry[]> {
    return this.inquiryRepository.find({
      order: { createdAt: 'DESC' },
    });
  }

  async updateStatus(id: string, status: InquiryStatus, internalNotes?: string): Promise<ContactInquiry> {
    const inquiry = await this.inquiryRepository.findOne({ where: { id } });
    if (!inquiry) throw new NotFoundException('Inquiry not found');
    inquiry.status = status;
    if (internalNotes !== undefined) inquiry.internalNotes = internalNotes;
    return this.inquiryRepository.save(inquiry);
  }

  async replyWithCv(
    id: string,
    payload: { subject?: string; message?: string; markResolved?: boolean; teamMemberId?: string },
    file?: Express.Multer.File,
  ): Promise<{ success: boolean; inquiry: ContactInquiry }> {
    const inquiry = await this.inquiryRepository.findOne({ where: { id } });
    if (!inquiry) throw new NotFoundException('Inquiry not found');

    const apiKey = process.env.RESEND_API_KEY;
    if (!apiKey) {
      throw new InternalServerErrorException('Email provider is not configured (missing RESEND_API_KEY).');
    }

    const contactSection =
      (await this.pageSectionRepository
        .findOne({ where: { pageKey: 'contact', sectionKey: 'contact_info' } })
        .catch(() => null)) ||
      (await this.pageSectionRepository
        .findOne({ where: { pageKey: 'contact', sectionKey: 'office' } })
        .catch(() => null));
    const content = (contactSection?.content || {}) as Record<string, any>;

    const rawSender = String(content.senderEmail || '').trim();
    const from = rawSender
      ? rawSender.includes('<')
        ? rawSender
        : `Geospatial Works <${rawSender}>`
      : process.env.RESEND_FROM || process.env.EMAIL_FROM || 'Geospatial Works <noreply@geospatialworks.com.bd>';

    const replyTo = String(content.cvRequestEmail || content.email || '').trim() || undefined;
    const requestedMember =
      inquiry.serviceType?.match(/^CV request:\s*(.+)$/i)?.[1] ||
      inquiry.message.match(/^CV request for (.+?)\. Organization:/)?.[1] ||
      'Team member';

    const subject = (payload.subject || '').trim() || `Requested CV: ${requestedMember}`;
    const messageText =
      (payload.message || '').trim() ||
      `Hello ${inquiry.fullName},\n\nPlease find the requested CV for ${requestedMember} attached.\n\nBest regards,\nGeospatial Works`;

    const escapeHtml = (value: string) =>
      value.replace(/[&<>"']/g, (character) =>
        ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[character] || character),
      );

    const html = `<div style="font-family:Arial,sans-serif;max-width:640px;margin:auto;color:#12284b;line-height:1.6"><div style="border-top:4px solid #153d7a;padding:24px;background:#ffffff;border:1px solid #e2e8f0;border-radius:8px"><p style="white-space:pre-wrap;margin:0">${escapeHtml(messageText)}</p></div></div>`;

    const emailBody: Record<string, any> = {
      from,
      to: [inquiry.email],
      subject,
      html,
      ...(replyTo ? { reply_to: replyTo } : {}),
    };

    let attachedFilename = file?.originalname || '';
    if (file?.buffer?.length) {
      emailBody.attachments = [
        {
          filename: file.originalname || 'cv.pdf',
          content: file.buffer.toString('base64'),
        },
      ];
    } else if (payload.teamMemberId) {
      const member = await this.teamMemberRepository.findOne({ where: { id: payload.teamMemberId } });
      if (!member) {
        throw new NotFoundException('Selected team member not found.');
      }
      const safeBase = (member.name || 'Team_Member').replace(/[^a-zA-Z0-9]+/g, '_').replace(/^_|_$/g, '');
      const uploadedPdfUrl = (member.structuredCv as Record<string, any> | null)?.cvPdfUrl;
      let attachedFromUpload = false;

      if (typeof uploadedPdfUrl === 'string' && uploadedPdfUrl.trim()) {
        const cleanUrl = uploadedPdfUrl.trim();
        if (cleanUrl.startsWith('/uploads/')) {
          const filePath = join(uploadDir, basename(cleanUrl));
          if (fs.existsSync(filePath)) {
            const fileBuffer = fs.readFileSync(filePath);
            attachedFilename = `${safeBase || 'Team_Member'}_CV.pdf`;
            emailBody.attachments = [{ filename: attachedFilename, content: fileBuffer.toString('base64') }];
            attachedFromUpload = true;
          }
        } else if (/^https?:\/\//i.test(cleanUrl)) {
          const fileRes = await fetch(cleanUrl, { signal: AbortSignal.timeout(15000) }).catch(() => null);
          if (fileRes?.ok) {
            const arr = await fileRes.arrayBuffer();
            attachedFilename = `${safeBase || 'Team_Member'}_CV.pdf`;
            emailBody.attachments = [{ filename: attachedFilename, content: Buffer.from(arr).toString('base64') }];
            attachedFromUpload = true;
          }
        }
      }

      if (!attachedFromUpload) {
        const generated = buildTeamMemberCvPdf(member);
        attachedFilename = generated.filename;
        emailBody.attachments = [
          {
            filename: generated.filename,
            content: generated.buffer.toString('base64'),
          },
        ];
      }
    } else {
      throw new BadRequestException('Select a team member CV or attach a CV file.');
    }

    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(emailBody),
      signal: AbortSignal.timeout(20000),
    });

    if (!response.ok) {
      const detail = await response.text().catch(() => '');
      this.logger.error(`Resend CV reply failed (${response.status}): ${detail}`);
      throw new BadRequestException(`Email provider error (HTTP ${response.status}): ${detail || 'Failed to send email'}`);
    }

    if (payload.markResolved !== false) {
      inquiry.status = InquiryStatus.RESOLVED;
    }
    const auditLine = `[CV sent to ${inquiry.email}${attachedFilename ? ` (${attachedFilename})` : ''} · ${new Date().toISOString()}]`;
    inquiry.internalNotes = inquiry.internalNotes ? `${inquiry.internalNotes}\n${auditLine}` : auditLine;
    const saved = await this.inquiryRepository.save(inquiry);

    return { success: true, inquiry: saved };
  }

  async deleteInquiry(id: string): Promise<{ success: boolean; id: string }> {
    const inquiry = await this.inquiryRepository.findOne({ where: { id } });
    if (!inquiry) throw new NotFoundException('Inquiry not found');
    await this.inquiryRepository.remove(inquiry);
    return { success: true, id };
  }
}

