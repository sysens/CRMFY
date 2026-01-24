/**
 * Dependency Injection Module
 * 
 * Central export point for DI container and related utilities.
 * Import this module to access the DI container and service resolver.
 */

export {
  container,
  injectable,
  inject,
  singleton,
  getService,
  services,
  SERVICE_TOKENS,
} from "./container"
