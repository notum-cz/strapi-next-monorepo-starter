import { randomUUID } from "node:crypto"

import { expect } from "@playwright/test"
import { tags } from "@repo/tests-shared/test-groups"

import type {
  StrapiMediaLibraryPage,
  UploadFile,
} from "../../../helpers/pages/Strapi/StrapiMediaLibraryPage"
import { strapiCmsTest as test } from "../../../helpers/strapi-fixtures"

/** A 1×1 PNG, so the tests need no image files in the repo. */
const PNG_PIXEL = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64"
)

/** A PNG with a name unique to the test. */
function pngFile(): UploadFile {
  return {
    name: `e2e-${randomUUID()}.png`,
    mimeType: "image/png",
    buffer: PNG_PIXEL,
  }
}

/** Uploads one PNG, checks the upload succeeded and returns its name. */
async function uploadPng(
  mediaLibrary: StrapiMediaLibraryPage
): Promise<string> {
  const file = pngFile()

  await mediaLibrary.upload(file)

  await expect(mediaLibrary.uploadSuccessDialog).toBeVisible()

  await mediaLibrary.closeUploadDialog()

  return file.name
}

// Uploads and changes files: strapiCmsTest runs it only against a local Strapi
// and resets its DB to the seed before every test, which also deletes the
// files the tests uploaded.
test.describe("Strapi media library", tags("cms"), () => {
  test.beforeEach(async ({ mediaLibrary }) => {
    await mediaLibrary.goTo()
  })

  test("uploads an image", async ({ mediaLibrary }) => {
    const file = pngFile()

    await mediaLibrary.upload(file)

    await expect(mediaLibrary.uploadSuccessDialog).toContainText(file.name)

    await mediaLibrary.closeUploadDialog()

    await expect(mediaLibrary.item(file.name)).toBeVisible()
    // The preview comes first; an icon may follow.
    await expect(
      mediaLibrary.item(file.name).getByRole("img").first()
    ).toBeVisible()

    // Reloaded, the library shows what Strapi stored.
    await mediaLibrary.goTo()

    await expect(mediaLibrary.item(file.name)).toBeVisible()
  })

  // An upload once failed now and then and only went through on a later
  // attempt; every upload in a row must succeed the first time.
  test("uploads several images one after another", async ({ mediaLibrary }) => {
    const names: string[] = []

    for (let attempt = 1; attempt <= 3; attempt++) {
      await test.step(`Upload ${attempt}`, async () => {
        names.push(await uploadPng(mediaLibrary))
      })
    }

    await mediaLibrary.goTo()

    for (const name of names) {
      await expect(mediaLibrary.item(name)).toBeVisible()
    }
  })

  test("edits the details of an image", async ({ mediaLibrary }) => {
    const altText = `E2E alt ${randomUUID()}`
    const caption = `E2E caption ${randomUUID()}`
    const name = await uploadPng(mediaLibrary)

    await mediaLibrary.openDetails(name)
    await mediaLibrary.altTextInput.fill(altText)
    await mediaLibrary.captionInput.fill(caption)
    await mediaLibrary.saveDetailsButton.click()

    await expect(mediaLibrary.fileUpdatedNotification).toBeVisible()

    await mediaLibrary.goTo()
    await mediaLibrary.openDetails(name)

    await expect(mediaLibrary.altTextInput).toHaveValue(altText)
    await expect(mediaLibrary.captionInput).toHaveValue(caption)
  })

  test("deletes an image", async ({ mediaLibrary }) => {
    const name = await uploadPng(mediaLibrary)

    await mediaLibrary.deleteItem(name)

    await expect(mediaLibrary.deletedNotification).toBeVisible()

    await mediaLibrary.goTo()

    await expect(mediaLibrary.item(name)).toHaveCount(0)
  })

  test("moves an image into a new folder", async ({ mediaLibrary }) => {
    const folder = `e2e-folder-${randomUUID()}`
    const name = await uploadPng(mediaLibrary)

    await mediaLibrary.createFolder(folder)

    await expect(mediaLibrary.folderCreatedNotification).toBeVisible()
    await expect(mediaLibrary.item(folder)).toBeVisible()

    // The move dialog lists only the folders known when the library loaded,
    // so a folder created since shows up there only after a reload.
    await mediaLibrary.goTo()
    await mediaLibrary.moveToFolder(name, folder)

    await expect(mediaLibrary.movedNotification).toBeVisible()
    await expect(mediaLibrary.item(name)).toHaveCount(0)

    await mediaLibrary.openFolder(folder)

    await expect(mediaLibrary.item(name)).toBeVisible()
  })

  test("picks a library image for the navbar logo", async ({ navbarPage }) => {
    await navbarPage.goTo()

    const fileName = await navbarPage.pickLibraryAsset(
      navbarPage.logoAddAssetButton
    )

    await expect(navbarPage.mediaAsset(fileName)).toBeVisible()

    await navbarPage.saveButton.click()

    await expect(navbarPage.savedNotification).toBeVisible()

    // Reloaded, the editor shows what Strapi stored, not the form state.
    await navbarPage.reload()

    await expect(navbarPage.mediaAsset(fileName)).toBeVisible()
  })
})
