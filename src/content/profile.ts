/**
 * Everything the city shows. Edit this file to update the portfolio; no code changes needed.
 * One house per `experience` entry (newest first, nearest the spawn), then a
 * "Projects" house, then "Education & Research" (with certificates) at the end of the street.
 *
 * Curated from the CVs in data/ (kept out of git): highlights only, the full story is on LinkedIn.
 */

export interface Link {
  label: string;
  url: string;
}

export interface Experience {
  /** Unique, URL-safe. Used for ids. */
  id: string;
  company: string;
  role: string;
  /** Free text, e.g. "2022 – now". */
  period: string;
  location?: string;
  summary: string;
  highlights: string[];
  tech: string[];
  links?: Link[];
  /** House wall color (hex). Optional: a palette color is used otherwise. */
  color?: string;
  /** What the inside looks like. Optional: themes rotate otherwise. */
  interior?: InteriorTheme;
}

export type InteriorTheme = 'office' | 'lab' | 'studio' | 'research';

export interface Education {
  school: string;
  degree: string;
  period: string;
  notes?: string;
}

export interface Certificate {
  name: string;
  issuer: string;
  year?: string;
  /** Short label for the badge in the library, e.g. 'AWS SA Pro'. */
  badge?: string;
  url?: string;
}

/** A prize, shown as a 3D medal (or cup) on the trophy shelf. */
export interface Award {
  title: string;
  medal: 'gold' | 'silver' | 'bronze' | 'cup';
}

/** Volunteering / leadership, shown as a pinned note on the community board. */
export interface Activity {
  title: string;
  role: string;
}

export interface Project {
  /** Unique, URL-safe. Used for ids. */
  id: string;
  name: string;
  summary: string;
  details?: string[];
  /** Logos shown at the stand (first one floats above it). */
  tech: string[];
  links?: Link[];
}

export interface Profile {
  name: string;
  title: string;
  /** Short intro shown on the welcome sign. */
  about: string;
  links: Link[];
  experience: Experience[];
  /** Things built outside a job. Shown in the Projects house; GitHub has the rest. */
  projects: Project[];
  education: Education[];
  /** Research roles, shown in the Education house (not as their own house). */
  research: Experience[];
  certificates: Certificate[];
  /** Trophy shelf in the Education house. */
  awards: Award[];
  /** Extracurricular activities board in the Education house. */
  community: Activity[];
}

export const PROFILE: Profile = {
  name: 'Dang The Hung',
  title: 'Problem Solver',
  about:
    'Hi, I’m Hung 👋 I used to be a doctor, now I engineer stuff. I like hard problems, fast teams and good tools. Every house on this street is a chapter of my story: walk up to a door and press Enter.',
  links: [
    { label: 'GitHub', url: 'https://github.com/dthung99' },
    { label: 'LinkedIn', url: 'https://www.linkedin.com/in/dthung/' },
    { label: 'Google Scholar', url: 'https://scholar.google.com/citations?user=J3C7uvEAAAAJ' },
    { label: 'Email', url: 'mailto:dthung.y17@gmail.com' },
  ],
  experience: [
    {
      id: 'the-customization-group',
      company: 'The Customization Group',
      role: 'Engineering Lead',
      period: '2025 – now',
      summary: 'Leading engineering teams across Vietnam, India and Europe.',
      highlights: [
        'Own and modernize two core platforms.',
        'Support and consult for other teams.',
        'AI-first, from planning to production.',
      ],
      tech: ['Java', 'Rust', 'Python', 'Node.js', 'Kafka', 'PostgreSQL', 'AWS', 'Claude'],
      interior: 'lab',
    },
    {
      id: 'starack',
      company: 'Starack',
      role: 'Software Engineer',
      period: '2024 – 2025',
      location: 'Outsourcing',
      summary: 'Built software for multiple international clients and mentored two developers.',
      highlights: [
        'Energy retailer (Australia): built the ETL pipeline moving billions of records.',
        'AI edtech (Singapore): optimized the PDF editor to load 4x faster.',
        'Tax firm (Australia): owned auth and the spreadsheet service.',
        'Real-estate app: owned the backend and DevOps.',
      ],
      tech: ['Java', 'Node.js', 'NestJS', 'Go', 'React', 'Next.js', 'Kafka', 'MongoDB', 'Docker', 'AWS'],
      interior: 'office',
    },
  ],
  projects: [
    {
      id: 'audisoft',
      name: 'Audisoft',
      summary: 'An AI-powered platform that helps an audit firm run its work.',
      details: [
        'Built solo, from idea to launch.',
        'Shaped together with the firm’s leadership.',
        'Running in production.',
      ],
      tech: ['Java', 'Spring Boot', 'React', 'TypeScript', 'Docker', 'Claude'],
    },
    {
      id: 'portfolio-city',
      name: 'This portfolio city',
      summary: 'You are standing in it: a 3D portfolio you can walk, run and punch your way through.',
      details: ['Babylon.js for 3D, Rapier for physics.', 'Every house is built from one content file.'],
      tech: ['Babylon.js', 'TypeScript'],
    },
    {
      id: 'medical-robotics',
      name: 'Medical Robotics',
      summary: 'Two MSc projects at King’s College London.',
      details: [
        'Needle navigation: plans a safe needle path into the brain and simulates a robot inserting it (3D Slicer + ROS).',
        'Concentric tube robot: tracks a thin, flexible surgical robot (MSc thesis, ROS).',
      ],
      tech: ['ROS', 'Python'],
      links: [
        {
          label: 'Needle navigation',
          url: 'https://github.com/dthung99/Image_guided_Navigation_for_Robotics_MSc_course',
        },
        { label: 'Concentric tube robot', url: 'https://github.com/dthung99/Thesis_Concentric_Tube_Robot' },
      ],
    },
  ],
  education: [
    {
      school: 'King’s College London, UK',
      degree: 'MSc Biomedical Engineering (Medical AI & Robotics), Distinction',
      period: '2023 – 2024',
    },
    {
      school: 'University of Medicine and Pharmacy at HCM City',
      degree: 'Doctor of Medicine (MD), Distinction',
      period: '2017 – 2023',
    },
    {
      school: 'Huynh Man Dat High School for the Gifted',
      degree: 'Gifted program, Mathematics',
      period: '2014 – 2017',
    },
  ],
  research: [
    {
      id: 'online-research-club',
      company: 'Online Research Club',
      role: 'Research Assistant & Data Analyst',
      period: '2019 – 2023',
      summary: 'Medical research alongside medical school: data analysis, automation and team leadership.',
      highlights: [
        'Published 10+ peer-reviewed papers, including first-author work.',
        'Led research teams of up to 20 people.',
        'Peer reviewer for medical journals.',
      ],
      tech: ['Python', 'R'],
    },
  ],
  certificates: [
    { name: 'AWS Certified Solutions Architect – Professional', issuer: 'Amazon Web Services', badge: 'AWS SA Pro' },
    { name: 'AWS Certified Security – Specialty', issuer: 'Amazon Web Services', badge: 'AWS Security' },
    { name: 'IELTS 8.0', issuer: 'British Council / IDP', badge: 'IELTS 8.0' },
  ],
  awards: [
    { title: 'Consolation prize, National Mathematics Contest for Excellent Students (twice)', medal: 'silver' },
    { title: 'Bronze, Mathematics Olympiad for High School and College Students', medal: 'bronze' },
    { title: 'Gold, National Violympic Math', medal: 'gold' },
    { title: '#1, Provincial Math Contest (twice)', medal: 'cup' },
  ],
  community: [
    { title: 'Myopia awareness for school kids', role: 'Project leader' },
    { title: 'Green Summer volunteer campaign', role: 'Steering committee' },
    { title: 'Health insurance awareness campaign', role: 'Head organizer' },
    { title: 'Organized 10+ student events', role: 'Student association' },
  ],
};
