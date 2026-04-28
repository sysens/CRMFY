-- Add SIP/PBX telephony provider without touching existing data.
ALTER TYPE "Provider" ADD VALUE IF NOT EXISTS 'sip';
