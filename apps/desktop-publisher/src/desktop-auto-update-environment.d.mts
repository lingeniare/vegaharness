/** Environment variable that selects the Desktop update deployment. */
export const DESKTOP_AUTO_UPDATE_ENV: 'DSH_DESKTOP_AUTO_UPDATE_ENV'
/** Environment variable that selects the updater backend. */
export const DESKTOP_UPDATE_PROVIDER_ENV: 'DSH_DESKTOP_UPDATE_PROVIDER'
/** Environment variable naming the GitHub Releases repository as owner/repo. */
export const DESKTOP_UPDATE_GITHUB_REPO_ENV: 'DSH_DESKTOP_UPDATE_GITHUB_REPO'
/** Credential environment consumed by GitHub Releases uploads. */
export const DESKTOP_GITHUB_TOKEN_ENV: 'DESKTOP_GITHUB_TOKEN'

/** Supported Desktop update deployment. */
export type DesktopAutoUpdateEnvironment = 'test' | 'production'

/** Directory name of one supported Desktop release target. */
export type DesktopAutoUpdateTarget = 'mac-arm64' | 'mac-x64' | 'win-x64' | 'linux-x64'

/** Supported target update channel. */
export type DesktopUpdateChannel = 'nightly' | 'stable' | 'develop'

/** Updater backend selected by the packaging environment. */
export type DesktopUpdateProvider = 'generic' | 'github'

/**
 * Name the fixed installer object shared by uploading and cache refresh.
 * @param target Supported Desktop target.
 * @returns Fixed download filename.
 */
export function desktopLatestInstallerFilename(target: DesktopAutoUpdateTarget): string

/**
 * Resolve the production website installer URL shared by approval, upload and purge.
 * @param target Supported Desktop target.
 * @returns Fixed production download URL.
 */
export function desktopWebsiteInstallerUrl(target: DesktopAutoUpdateTarget): string

/**
 * Name the fixed installer asset inside a GitHub release; /releases/latest/download resolves it.
 * @param target Supported Desktop target.
 * @returns Fixed release asset name.
 */
export function desktopGithubInstallerFilename(target: DesktopAutoUpdateTarget): string

/** Public updater URL and object prefixes for one generic release target. */
export interface DesktopGenericUpdateConfig {
  readonly provider: 'generic'
  readonly environment: DesktopAutoUpdateEnvironment
  readonly channel: DesktopUpdateChannel
  readonly target: DesktopAutoUpdateTarget
  readonly origin: string
  readonly publicUrl: string
  readonly keyPrefix: string
  readonly binaryKeyPrefix: string
}

/** GitHub Releases coordinates for one release target. */
export interface DesktopGithubUpdateConfig {
  readonly provider: 'github'
  readonly environment: DesktopAutoUpdateEnvironment
  readonly channel: DesktopUpdateChannel
  readonly target: DesktopAutoUpdateTarget
  readonly owner: string
  readonly repo: string
  readonly origin: 'https://github.com'
  readonly publicUrl: string
}

/** Public updater destination for one release target. */
export type DesktopAutoUpdateConfig = DesktopGenericUpdateConfig | DesktopGithubUpdateConfig

/** Public updater URL and private COS destination for one upload target. */
export interface DesktopGenericUploadConfig extends DesktopGenericUpdateConfig {
  readonly bucket: string
  readonly secretIdEnvName: string
  readonly secretKeyEnvName: string
}

/** GitHub Releases destination and credential environment for one upload target. */
export interface DesktopGithubUploadConfig extends DesktopGithubUpdateConfig {
  readonly tokenEnvName: 'DESKTOP_GITHUB_TOKEN'
}

/** Private destination for one upload target. */
export type DesktopUploadConfig = DesktopGenericUploadConfig | DesktopGithubUploadConfig

/**
 * Resolve the updater backend, defaulting omitted settings to generic object storage.
 * @param env Packaging or upload settings.
 * @returns Validated provider.
 */
export function resolveDesktopUpdateProvider(env: NodeJS.ProcessEnv): DesktopUpdateProvider

/**
 * Resolve the GitHub Releases repository that owns update feeds and binaries.
 * @param env Packaging or upload settings.
 * @returns Validated repository coordinates.
 */
export function resolveDesktopGithubRepository(
  env: NodeJS.ProcessEnv,
): { readonly owner: string; readonly repo: string }

/**
 * Resolve the update deployment, defaulting local release work to test.
 * @param env - Packaging or upload environment.
 * @returns Validated deployment name.
 */
export function resolveDesktopAutoUpdateEnvironment(
  env: NodeJS.ProcessEnv,
): DesktopAutoUpdateEnvironment

/**
 * Resolve one supported platform and architecture to its update directory.
 * @param platform - Target Node.js platform.
 * @param arch - Target Node.js architecture.
 * @returns Update target directory.
 */
export function resolveDesktopAutoUpdateTarget(
  platform: NodeJS.Platform,
  arch: string,
): DesktopAutoUpdateTarget

/**
 * Return the local completion record filename for one packaged target.
 * @param target - Supported release target.
 * @returns Filename stored beside electron-builder artifacts.
 */
export function desktopBuildRecordFilename(target: DesktopAutoUpdateTarget): string

/**
 * Return the electron-builder channel metadata filename for an application version.
 * @param version - Desktop semantic version.
 * @param platform - Target platform.
 * @returns Channel metadata filename emitted for the target.
 */
export function desktopUpdateMetadataFilename(
  version: string,
  platform: NodeJS.Platform,
  channel?: DesktopUpdateChannel,
): string

/**
 * Resolve the public updater URL and object prefixes for one release target.
 * @param env - Packaging or upload environment.
 * @param platform - Target Node.js platform.
 * @param arch - Target Node.js architecture.
 * @returns Resolved updater configuration.
 * @throws When the test deployment lacks a valid HTTPS origin or a 32-character lowercase hexadecimal release ID.
 */
export function resolveDesktopAutoUpdateConfig(
  env: NodeJS.ProcessEnv,
  platform: NodeJS.Platform,
  arch: string,
): DesktopAutoUpdateConfig

/**
 * Resolve the public updater URL and private COS destination for one upload target.
 * @param env - Upload environment.
 * @param platform - Target Node.js platform.
 * @param arch - Target Node.js architecture.
 * @returns Resolved upload configuration.
 * @throws When the selected deployment lacks a bucket or valid updater configuration.
 */
export function resolveDesktopUploadConfig(
  env: NodeJS.ProcessEnv,
  platform: NodeJS.Platform,
  arch: string,
): DesktopUploadConfig

/**
 * Validate a target update channel.
 * @param channel Candidate channel.
 * @returns Validated channel.
 */
export function validateDesktopUpdateChannel(channel: string): DesktopUpdateChannel

/**
 * Resolve the target update channel, defaulting omitted settings to stable.
 * @param env Packaging or upload settings.
 * @returns Validated target channel.
 */
export function resolveDesktopUpdateChannel(env?: NodeJS.ProcessEnv): DesktopUpdateChannel

/**
 * Read a required nonempty deployment setting.
 * @param env Packaging or upload settings.
 * @param name Setting name included in missing-value diagnostics.
 * @returns Trimmed setting value.
 */
export function requiredEnvironmentValue(env: NodeJS.ProcessEnv, name: string): string
