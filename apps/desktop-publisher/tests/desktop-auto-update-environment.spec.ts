import { describe, expect, it } from 'vitest'
import {
  desktopBuildRecordFilename,
  desktopWebsiteInstallerUrl,
  desktopUpdateMetadataFilename,
  resolveDesktopAutoUpdateConfig,
  resolveDesktopAutoUpdateEnvironment,
  resolveDesktopAutoUpdateTarget,
  resolveDesktopUploadConfig,
} from '@deepseek-ai/dsh-desktop-publisher/desktop-auto-update-environment.mjs'

const RELEASE_ID = '0123456789abcdef0123456789abcdef'

describe('desktop auto-update environment', () => {
  it.each([undefined, 'test'])('requires a release ID for deployment %s', (deployment) => {
    const environment = { DSH_DESKTOP_AUTO_UPDATE_ENV: deployment, DOWNLOAD_TEST_ORIGIN: 'https://updates.example.com',
      DOWNLOAD_TEST_COS_BUCKET: 'test-bucket' }
    expect(() => resolveDesktopAutoUpdateConfig(environment, 'win32', 'x64')).toThrow(/DOWNLOAD_TEST_RELEASE_ID/u)
    expect(() => resolveDesktopUploadConfig(environment, 'win32', 'x64')).toThrow(/DOWNLOAD_TEST_RELEASE_ID/u)
  })

  it.each(['', ' ', 'release-1', 'a'.repeat(31), 'a'.repeat(33), 'A'.repeat(32), 'g'.repeat(32),
    '../feeds', '01234567-89ab-cdef-0123-456789abcdef', `${RELEASE_ID}/bin`])('rejects invalid test release ID %j', (id) => {
    const environment = { DOWNLOAD_TEST_ORIGIN: 'https://updates.example.com', DOWNLOAD_TEST_RELEASE_ID: id }
    expect(() => resolveDesktopAutoUpdateConfig(environment, 'darwin', 'arm64')).toThrow(/DOWNLOAD_TEST_RELEASE_ID/u)
  })

  it.each([['darwin', 'arm64', 'mac-arm64'], ['darwin', 'x64', 'mac-x64'], ['win32', 'x64', 'win-x64']] as const)
  ('uses one test release directory for %s %s feeds and binaries', (platform, arch, target) => {
    expect(resolveDesktopAutoUpdateConfig({ DOWNLOAD_TEST_ORIGIN: 'https://updates.example.com',
      DOWNLOAD_TEST_RELEASE_ID: RELEASE_ID }, platform, arch)).toMatchObject({
      publicUrl: `https://updates.example.com/dsh-desk/${RELEASE_ID}/feeds/${target}/`,
      keyPrefix: `dsh-desk/${RELEASE_ID}/feeds/${target}`,
      binaryKeyPrefix: `dsh-desk/${RELEASE_ID}/bin/${target}/stable`,
    })
  })

  it('defaults packages and uploads to the test deployment', () => {
    expect(resolveDesktopAutoUpdateEnvironment({})).toBe('test')
    expect(resolveDesktopAutoUpdateConfig({
      DOWNLOAD_TEST_ORIGIN: 'https://desktop-updates.example.com/',
      DOWNLOAD_TEST_RELEASE_ID: RELEASE_ID,
    }, 'darwin', 'arm64')).toEqual({
      provider: 'generic',
      environment: 'test', channel: 'stable',
      target: 'mac-arm64',
      origin: 'https://desktop-updates.example.com',
      publicUrl: `https://desktop-updates.example.com/dsh-desk/${RELEASE_ID}/feeds/mac-arm64/`,
      keyPrefix: `dsh-desk/${RELEASE_ID}/feeds/mac-arm64`,
      binaryKeyPrefix: `dsh-desk/${RELEASE_ID}/bin/mac-arm64/stable`,
    })
    expect(resolveDesktopUploadConfig({
      DOWNLOAD_TEST_ORIGIN: 'https://desktop-updates.example.com/',
      DOWNLOAD_TEST_RELEASE_ID: RELEASE_ID,
      DOWNLOAD_TEST_COS_BUCKET: 'test-download-bucket',
    }, 'darwin', 'arm64')).toMatchObject({
      bucket: 'test-download-bucket',
      secretIdEnvName: 'DOWNLOAD_TEST_COS_SECRET_ID',
      secretKeyEnvName: 'DOWNLOAD_TEST_COS_SECRET_KEY',
    })
  })

  it.each([undefined, RELEASE_ID, 'unused-test-value'])('keeps production paths independent of test release ID %s', (id) => {
    expect(resolveDesktopAutoUpdateConfig({
      DSH_DESKTOP_AUTO_UPDATE_ENV: 'production',
      DOWNLOAD_TEST_RELEASE_ID: id,
    }, 'win32', 'x64')).toMatchObject({
      environment: 'production',
      target: 'win-x64',
      publicUrl: 'https://download.deepseek.com/dsh-desk/feeds/win-x64/',
      binaryKeyPrefix: 'dsh-desk/bin/win-x64/stable',
    })
    expect(resolveDesktopUploadConfig({
      DSH_DESKTOP_AUTO_UPDATE_ENV: 'production',
      DOWNLOAD_PROD_COS_BUCKET: 'production-download-bucket',
    }, 'win32', 'x64')).toMatchObject({
      bucket: 'production-download-bucket',
      secretIdEnvName: 'DOWNLOAD_PROD_COS_SECRET_ID',
      secretKeyEnvName: 'DOWNLOAD_PROD_COS_SECRET_KEY',
    })
  })

  it('requires the selected deployment origin for packages and bucket only for uploads', () => {
    expect(() => resolveDesktopAutoUpdateConfig({}, 'darwin', 'arm64'))
      .toThrow(/DOWNLOAD_TEST_ORIGIN/u)
    expect(resolveDesktopAutoUpdateConfig({
      DOWNLOAD_TEST_ORIGIN: 'https://desktop-updates.example.com',
      DOWNLOAD_TEST_RELEASE_ID: RELEASE_ID,
    }, 'darwin', 'arm64').publicUrl).toContain('/mac-arm64/')
    expect(() => resolveDesktopUploadConfig({
      DOWNLOAD_TEST_ORIGIN: 'https://desktop-updates.example.com',
      DOWNLOAD_TEST_RELEASE_ID: RELEASE_ID,
    }, 'darwin', 'arm64')).toThrow(/DOWNLOAD_TEST_COS_BUCKET/u)
    expect(() => resolveDesktopUploadConfig({
      DSH_DESKTOP_AUTO_UPDATE_ENV: 'production',
    }, 'win32', 'x64')).toThrow(/DOWNLOAD_PROD_COS_BUCKET/u)
  })

  it('rejects a test download URL that is not an HTTPS origin', () => {
    expect(() => resolveDesktopAutoUpdateConfig({
      DOWNLOAD_TEST_ORIGIN: 'https://desktop-updates.example.com/releases',
    }, 'darwin', 'arm64')).toThrow(/HTTPS origin without a path/u)
    expect(() => resolveDesktopAutoUpdateConfig({
      DOWNLOAD_TEST_ORIGIN: 'http://desktop-updates.example.com',
    }, 'darwin', 'arm64')).toThrow(/HTTPS origin/u)
  })

  it('rejects unknown deployments and targets', () => {
    expect(() => resolveDesktopAutoUpdateEnvironment({
      DSH_DESKTOP_AUTO_UPDATE_ENV: 'staging',
    })).toThrow(/test.*production/u)
    expect(resolveDesktopAutoUpdateTarget('linux', 'x64')).toBe('linux-x64')
    expect(() => resolveDesktopUploadConfig({ DSH_DESKTOP_AUTO_UPDATE_ENV: 'production' }, 'linux', 'x64')).toThrow(/unsupported target/u)
    expect(desktopBuildRecordFilename('linux-x64')).toBe('linux-x64-release.json')
  })

  it('resolves an explicit nightly channel for target publication', () => {
    const config = resolveDesktopAutoUpdateConfig({
      DSH_DESKTOP_AUTO_UPDATE_ENV: 'production', DSH_DESKTOP_UPDATE_CHANNEL: 'nightly',
    }, 'darwin', 'arm64')
    expect(config).toMatchObject({
      channel: 'nightly', binaryKeyPrefix: 'dsh-desk/bin/mac-arm64/nightly',
    })
    expect(desktopUpdateMetadataFilename('1.2.3', 'darwin', 'nightly')).toBe('nightly-mac.yml')
    expect(() => resolveDesktopAutoUpdateConfig({
      DSH_DESKTOP_AUTO_UPDATE_ENV: 'production', DSH_DESKTOP_UPDATE_CHANNEL: 'beta',
    }, 'darwin', 'arm64')).toThrow(/unsupported update channel/u)
  })

  it('uses Nightly metadata for stable and prerelease Desktop versions', () => {
    expect(desktopUpdateMetadataFilename('1.2.3', 'darwin')).toBe('stable-mac.yml')
    expect(desktopUpdateMetadataFilename('1.2.3-alpha.4', 'darwin')).toBe('stable-mac.yml')
    expect(desktopUpdateMetadataFilename('1.2.3-beta.2', 'win32')).toBe('stable.yml')
    expect(() => desktopUpdateMetadataFilename('not-semver', 'darwin')).toThrow(/invalid Desktop version/u)
    for (const channel of ['develop', 'nightly', 'stable'] as const) {
      expect(desktopUpdateMetadataFilename('1.2.3', 'linux', channel)).toBe(`${channel}-linux.yml`)
    }
  })

  describe('github update provider', () => {
    const github = {
      DSH_DESKTOP_UPDATE_PROVIDER: 'github',
      DSH_DESKTOP_UPDATE_GITHUB_REPO: 'lingeniare/vegaharness',
    }

    it('resolves repository coordinates without object-storage settings', () => {
      expect(resolveDesktopAutoUpdateConfig({
        ...github, DSH_DESKTOP_UPDATE_CHANNEL: 'stable', DSH_DESKTOP_AUTO_UPDATE_ENV: 'production',
      }, 'win32', 'x64')).toEqual({
        provider: 'github',
        environment: 'production',
        channel: 'stable',
        target: 'win-x64',
        owner: 'lingeniare',
        repo: 'vegaharness',
        origin: 'https://github.com',
        publicUrl: 'https://github.com/lingeniare/vegaharness/releases',
      })
    })

    it('names a token credential instead of a COS destination', () => {
      expect(resolveDesktopUploadConfig(github, 'darwin', 'arm64')).toMatchObject({
        provider: 'github',
        owner: 'lingeniare',
        repo: 'vegaharness',
        tokenEnvName: 'DESKTOP_GITHUB_TOKEN',
      })
    })

    it('requires the repository before resolving any github destination', () => {
      expect(() => resolveDesktopAutoUpdateConfig({ DSH_DESKTOP_UPDATE_PROVIDER: 'github' }, 'win32', 'x64'))
        .toThrow(/UPDATE_GITHUB_REPO/u)
      expect(() => resolveDesktopUploadConfig({ DSH_DESKTOP_UPDATE_PROVIDER: 'github' }, 'win32', 'x64'))
        .toThrow(/UPDATE_GITHUB_REPO/u)
    })

    it.each(['cos', 'spaces', 'GitHub'])('rejects unknown update provider %j', (provider) => {
      expect(() => resolveDesktopAutoUpdateConfig({ DSH_DESKTOP_UPDATE_PROVIDER: provider }, 'win32', 'x64'))
        .toThrow(/UPDATE_PROVIDER/u)
    })

    it.each(['', 'owner', 'owner/', '/repo', 'owner/repo/extra', 'a b/c', 'https://github.com/a/b', 'owner//repo'])
    ('rejects invalid github repository %j', (repository) => {
      expect(() => resolveDesktopAutoUpdateConfig({
        DSH_DESKTOP_UPDATE_PROVIDER: 'github', DSH_DESKTOP_UPDATE_GITHUB_REPO: repository,
      }, 'win32', 'x64')).toThrow(/UPDATE_GITHUB_REPO/u)
    })
  })
})

it.each([
  ['mac-arm64', 'dsh-latest-macos-arm64.dmg'],
  ['mac-x64', 'dsh-latest-macos-x64.dmg'],
  ['win-x64', 'dsh-latest-windows-x64.exe'],
] as const)('uses the production origin for website target %s', (target, filename) => {
  expect(desktopWebsiteInstallerUrl(target)).toBe(`https://download.deepseek.com/desktop/${filename}`)
})

it.each([['darwin', 'arm64', 'mac-arm64', 'stable-mac.yml'], ['darwin', 'x64', 'mac-x64', 'stable-mac.yml'], ['win32', 'x64', 'win-x64', 'stable.yml']] as const)
('routes stable metadata and binaries separately for %s %s', (platform, arch, target, filename) => {
  const config = resolveDesktopAutoUpdateConfig({ DSH_DESKTOP_AUTO_UPDATE_ENV: 'production', DSH_DESKTOP_UPDATE_CHANNEL: 'stable' }, platform, arch)
  expect(config.channel).toBe('stable')
  if (config.provider !== 'generic') throw new Error('expected the generic destination')
  expect(config.keyPrefix).toBe(`dsh-desk/feeds/${target}`)
  expect(config.binaryKeyPrefix).toBe(`dsh-desk/bin/${target}/stable`)
  expect(desktopUpdateMetadataFilename('1.0.0', platform)).toBe(filename)
})


it.each(['stable', 'develop', 'nightly'] as const)('isolates %s binaries while preserving feed paths', (channel) => {
  for (const [platform, arch, target] of [['darwin', 'arm64', 'mac-arm64'], ['win32', 'x64', 'win-x64']] as const) {
    const config = resolveDesktopAutoUpdateConfig({ DSH_DESKTOP_AUTO_UPDATE_ENV: 'production',
      DSH_DESKTOP_UPDATE_CHANNEL: channel }, platform, arch)
    if (config.provider !== 'generic') throw new Error('expected generic provider')
    expect(config.keyPrefix).toBe(`dsh-desk/feeds/${target}`)
    expect(config.binaryKeyPrefix).toBe(`dsh-desk/bin/${target}${channel === 'nightly' ? '' : `/${channel}`}`)
    expect(desktopUpdateMetadataFilename('1.2.3-rc.5', platform, channel))
      .toBe(`${channel}${platform === 'darwin' ? '-mac' : ''}.yml`)
  }
})
