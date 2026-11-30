import { BadRequestException, Injectable, InternalServerErrorException, Logger, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { JobPost, JobStatus } from '../../entities/job-post.entity';
import { JobApplication, ApplicationStatus } from '../../entities/job-application.entity';
import { PageSection } from '../../entities/page-section.entity';
import { reorderRecords } from '../../common/reorder-records';
import {
  CreateJobPostDto,
  UpdateJobPostDto,
  CreateApplicationDto,
  UpdateApplicationStatusDto,
} from './dto/career.dto';

@Injectable()
export class CareersService {
  private readonly logger = new Logger(CareersService.name);
  constructor(
    @InjectRepository(JobPost)
    private readonly jobPostRepo: Repository<JobPost>,
    @InjectRepository(JobApplication)
    private readonly applicationRepo: Repository<JobApplication>,
    @InjectRepository(PageSection)
    private readonly pageSectionRepo: Repository<PageSection>,
  ) {}

  // ===================== JOB POSTS =====================
  async findAllJobs(includeAll = false): Promise<JobPost[]> {
    const qb = this.jobPostRepo
      .createQueryBuilder('job')
      .leftJoinAndSelect('job.applications', 'applications')
      .loadRelationCountAndMap('job.applicationCount', 'job.applications');

    if (!includeAll) {
      qb.where('job.isActive = :active', { active: true }).andWhere('job.status = :status', {
        status: JobStatus.PUBLISHED,
      });
    }

    return qb.orderBy('job.sortOrder', 'ASC').addOrderBy('job.createdAt', 'DESC').getMany();
  }

  async findJobBySlug(slug: string): Promise<JobPost> {
    const job = await this.jobPostRepo.findOne({
      where: { slug },
      relations: ['applications'],
    });
    if (!job) {
      throw new NotFoundException(`Job posting "${slug}" not found`);
    }
    return job;
  }

  async findJobById(id: string): Promise<JobPost> {
    const job = await this.jobPostRepo.findOne({
      where: { id },
      relations: ['applications'],
    });
    if (!job) {
      throw new NotFoundException(`Job posting with ID "${id}" not found`);
    }
    return job;
  }

  async createJob(dto: CreateJobPostDto): Promise<JobPost> {
    const slug =
      dto.slug ||
      dto.title
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/(^-|-$)+/g, '');

    const job = this.jobPostRepo.create({
      ...dto,
      slug,
    });
    return this.jobPostRepo.save(job);
  }

  async updateJob(id: string, dto: UpdateJobPostDto): Promise<JobPost> {
    const job = await this.findJobById(id);
    Object.assign(job, dto);
    return this.jobPostRepo.save(job);
  }

  async deleteJob(id: string): Promise<{ success: boolean; message: string }> {
    const job = await this.findJobById(id);
    await this.jobPostRepo.remove(job);
    return { success: true, message: `Job ${job.title} deleted successfully` };
  }

  async reorderJobs(ids: string[]): Promise<void> {
    return reorderRecords(this.jobPostRepo, ids);
  }

  // ===================== APPLICATIONS =====================
  async submitApplication(dto: CreateApplicationDto): Promise<JobApplication> {
    let jobPost: JobPost | null = null;
    if (dto.jobPostId) {
      jobPost = await this.jobPostRepo.findOne({ where: { id: dto.jobPostId } });
    }

    const application = this.applicationRepo.create({
      ...dto,
      jobPost: jobPost || undefined,
      status: ApplicationStatus.NEW,
    });

    const saved = await this.applicationRepo.save(application);
    void this.sendStageEmail(saved, ApplicationStatus.NEW).catch((err: unknown) => {
      this.logger.warn(`Auto-mail failed on application ${saved.id}: ${err instanceof Error ? err.message : String(err)}`);
    });
    return saved;
  }

  async findAllApplications(jobPostId?: string, search?: string): Promise<JobApplication[]> {
    const qb = this.applicationRepo
      .createQueryBuilder('app')
      .leftJoinAndSelect('app.jobPost', 'jobPost');

    if (jobPostId && jobPostId !== 'all') {
      qb.andWhere('app.jobPostId = :jobPostId', { jobPostId });
    }

    if (search && search.trim().length > 0) {
      const q = `%${search.trim().toLowerCase()}%`;
      qb.andWhere(
        '(LOWER(app.fullName) LIKE :q OR LOWER(app.email) LIKE :q OR LOWER(app.phone) LIKE :q OR LOWER(jobPost.title) LIKE :q)',
        { q },
      );
    }

    return qb.orderBy('app.createdAt', 'DESC').getMany();
  }

  async updateApplicationStatus(id: string, dto: UpdateApplicationStatusDto): Promise<JobApplication> {
    const application = await this.applicationRepo.findOne({
      where: { id },
      relations: ['jobPost'],
    });
    if (!application) {
      throw new NotFoundException(`Application with ID "${id}" not found`);
    }

    const previousStatus = application.status;
    if (dto.status !== undefined) application.status = dto.status;
    if (dto.internalNotes !== undefined) application.internalNotes = dto.internalNotes;

    const saved = await this.applicationRepo.save(application);
    if (dto.status !== undefined && dto.status !== previousStatus && dto.sendEmail !== false) {
      void this.sendStageEmail(saved, dto.status).catch((err: unknown) => {
        this.logger.warn(`Stage auto-mail failed for ${saved.id}: ${err instanceof Error ? err.message : String(err)}`);
      });
    }
    return saved;
  }

  private buildStageTemplate(application: JobApplication, stage: string): { subject: string; body: string } {
    const role = application.jobPost?.title || 'your application';
    const name = application.fullName || 'Applicant';
    switch (stage) {
      case ApplicationStatus.NEW:
        return {
          subject: `Application Received — ${role} | Geospatial Works`,
          body: `Dear ${name},\n\nThank you for applying for ${role} at Geospatial Works Bangladesh. We have received your application and our recruitment team will review your profile shortly.\n\nBest regards,\nRecruitment Team\nGeospatial Works Bangladesh`,
        };
      case ApplicationStatus.REVIEWING:
        return {
          subject: `Application Under Review — ${role} | Geospatial Works`,
          body: `Dear ${name},\n\nYour application for ${role} is currently under active review by our engineering & HR team. We will update you as soon as the evaluation progresses.\n\nBest regards,\nRecruitment Team\nGeospatial Works Bangladesh`,
        };
      case ApplicationStatus.SHORTLISTED:
        return {
          subject: `Shortlisted for ${role} — Geospatial Works`,
          body: `Dear ${name},\n\nCongratulations! You have been shortlisted for ${role} at Geospatial Works Bangladesh. Our team will contact you shortly with interview scheduling details.\n\nBest regards,\nRecruitment Team\nGeospatial Works Bangladesh`,
        };
      case ApplicationStatus.INTERVIEWED:
        return {
          subject: `Interview Invitation / Next Steps — ${role} | Geospatial Works`,
          body: `Dear ${name},\n\nThank you for interviewing with us for ${role} at Geospatial Works Bangladesh. We are completing final evaluations and will follow up with you shortly.\n\nBest regards,\nRecruitment Team\nGeospatial Works Bangladesh`,
        };
      case ApplicationStatus.HIRED:
        return {
          subject: `Offer & Welcome to Geospatial Works — ${role}`,
          body: `Dear ${name},\n\nCongratulations! We are delighted to offer you the position of ${role} at Geospatial Works Bangladesh. Our HR team will reach out with your onboarding schedule and offer documentation.\n\nWelcome aboard!\nGeospatial Works Bangladesh`,
        };
      case ApplicationStatus.REJECTED:
        return {
          subject: `Application Update — ${role} | Geospatial Works`,
          body: `Dear ${name},\n\nThank you for your interest in ${role} at Geospatial Works Bangladesh. After careful review, we have decided to move forward with other candidates at this time. We appreciate your time and wish you every success.\n\nBest regards,\nRecruitment Team\nGeospatial Works Bangladesh`,
        };
      default:
        return {
          subject: `Application Update — ${role} | Geospatial Works`,
          body: `Dear ${name},\n\nThere is an update on your application for ${role} at Geospatial Works Bangladesh (Status: ${stage}).\n\nBest regards,\nRecruitment Team\nGeospatial Works Bangladesh`,
        };
    }
  }

  private async getSenderConfig(): Promise<{ from: string; replyTo?: string }> {
    const contactSection =
      (await this.pageSectionRepo
        .findOne({ where: { pageKey: 'contact', sectionKey: 'contact_info' } })
        .catch(() => null)) ||
      (await this.pageSectionRepo
        .findOne({ where: { pageKey: 'contact', sectionKey: 'office' } })
        .catch(() => null));
    const content = (contactSection?.content || {}) as Record<string, any>;
    const rawSender = String(content.senderEmail || '').trim();
    const from = rawSender
      ? rawSender.includes('<')
        ? rawSender
        : `Geospatial Works <${rawSender}>`
      : process.env.RESEND_FROM || process.env.EMAIL_FROM || 'Geospatial Works <noreply@geospatialworks.com.bd>';
    const replyTo = String(content.emailCareers || content.cvRequestEmail || content.email || '').trim() || undefined;
    return { from, replyTo };
  }

  async sendStageEmail(application: JobApplication, stage: string, customSubject?: string, customBody?: string): Promise<void> {
    const apiKey = process.env.RESEND_API_KEY;
    if (!apiKey || !application.email) return;

    const { from, replyTo } = await this.getSenderConfig();
    const tpl = this.buildStageTemplate(application, stage);
    const subject = (customSubject || '').trim() || tpl.subject;
    const bodyText = (customBody || '').trim() || tpl.body;
    const escapeHtml = (value: string) =>
      value.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] || c));

    const html = `<div style="font-family:Arial,sans-serif;max-width:640px;margin:auto;color:#12284b;line-height:1.6"><div style="border-top:4px solid #153d7a;padding:24px;background:#ffffff;border:1px solid #e2e8f0;border-radius:8px"><p style="white-space:pre-wrap;margin:0">${escapeHtml(bodyText)}</p></div></div>`;

    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        from,
        to: [application.email],
        subject,
        html,
        ...(replyTo ? { reply_to: replyTo } : {}),
      }),
      signal: AbortSignal.timeout(15000),
    });

    if (!response.ok) {
      const detail = await response.text().catch(() => '');
      throw new BadRequestException(`Email provider error (HTTP ${response.status}): ${detail || 'Failed to send'}`);
    }
  }

  async sendCustomCandidateEmail(id: string, subject?: string, body?: string): Promise<{ success: boolean }> {
    const apiKey = process.env.RESEND_API_KEY;
    if (!apiKey) {
      throw new InternalServerErrorException('Email provider is not configured (missing RESEND_API_KEY).');
    }
    const application = await this.applicationRepo.findOne({ where: { id }, relations: ['jobPost'] });
    if (!application) throw new NotFoundException(`Application with ID "${id}" not found`);
    await this.sendStageEmail(application, application.status || ApplicationStatus.REVIEWING, subject, body);
    return { success: true };
  }

  async deleteApplication(id: string): Promise<{ success: boolean }> {
    const application = await this.applicationRepo.findOne({ where: { id } });
    if (!application) {
      throw new NotFoundException(`Application with ID "${id}" not found`);
    }
    await this.applicationRepo.remove(application);
    return { success: true };
  }
}
