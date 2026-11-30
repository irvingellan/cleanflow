import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";
import { TranslationProvider } from "../../i18n/translations.js";
import { PropertyCleanerAccess } from "./PropertyCleanerAccess.jsx";
import {
  editPropertyAccessPhoto, getPropertyAccessPhoto, listPropertyAccessPhotos, removePropertyAccessPhoto, uploadPropertyAccessPhoto,
} from "./propertyService.js";

vi.mock("./propertyService.js", () => ({
  editPropertyAccessPhoto: vi.fn(),
  getPropertyAccessPhoto: vi.fn(),
  listPropertyAccessPhotos: vi.fn(),
  removePropertyAccessPhoto: vi.fn(),
  uploadPropertyAccessPhoto: vi.fn(),
}));

afterEach(() => { vi.restoreAllMocks(); });

it("lists previews, uploads a captioned photo, and confirms removal inside the access section", async () => {
  localStorage.setItem("cleanflow-language", "en");
  const photo = { id: "a".repeat(32), caption: "Side gate" };
  listPropertyAccessPhotos.mockResolvedValue([]);
  uploadPropertyAccessPhoto.mockResolvedValue({ photo });
  getPropertyAccessPhoto.mockResolvedValue({ contentType: "image/jpeg", dataBase64: "/9j/2Q==" });
  removePropertyAccessPhoto.mockResolvedValue({ removed: true });
  const confirm = vi.spyOn(window, "confirm").mockReturnValueOnce(false).mockReturnValueOnce(true);
  const user = userEvent.setup();
  render(<TranslationProvider><PropertyCleanerAccess property={{ id: "house" }} onSave={vi.fn()} /></TranslationProvider>);
  expect(listPropertyAccessPhotos).not.toHaveBeenCalled();
  await user.click(screen.getByText("Photos for the cleaner"));
  expect(await screen.findByText(/Up to 8 photos/)).toBeVisible();
  const file = new File([new Uint8Array([255, 216, 255, 217])], "gate.jpg", { type: "image/jpeg" });
  const upload = await screen.findByLabelText("Add photo");
  expect(upload).toHaveAttribute("accept", "image/*");
  await user.type(screen.getByLabelText("Caption (optional)"), photo.caption);
  await user.upload(upload, file);
  expect(await screen.findByRole("img", { name: photo.caption })).toHaveAttribute("src", "data:image/jpeg;base64,/9j/2Q==");
  expect(listPropertyAccessPhotos).toHaveBeenCalledWith("house");
  expect(uploadPropertyAccessPhoto).toHaveBeenCalledWith({
    propertyId: "house", contentType: "image/jpeg", dataBase64: "/9j/2Q==", caption: photo.caption,
  });
  expect(getPropertyAccessPhoto).toHaveBeenCalledWith("house", photo.id);
  const remove = screen.getByRole("button", { name: "Remove photo" });
  await user.click(remove);
  expect(removePropertyAccessPhoto).not.toHaveBeenCalled();
  await user.click(remove);
  await waitFor(() => expect(screen.queryByText(photo.caption)).toBeNull());
  expect(confirm).toHaveBeenCalledWith("Remove this access photo?");
  expect(removePropertyAccessPhoto).toHaveBeenCalledWith("house", photo.id);
});

it("edits a stored caption and moves a photo, even when the house is full", async () => {
  vi.clearAllMocks();
  localStorage.setItem("cleanflow-language", "en");
  const photos = Array.from({ length: 8 }, (_unused, index) => ({ id: String(index).repeat(32), caption: index ? `Photo ${index}` : "" }));
  listPropertyAccessPhotos.mockResolvedValue(photos);
  getPropertyAccessPhoto.mockResolvedValue({ contentType: "image/jpeg", dataBase64: "/9j/2Q==" });
  const user = userEvent.setup();
  render(<TranslationProvider><PropertyCleanerAccess property={{ id: "house" }} onSave={vi.fn()} /></TranslationProvider>);
  await user.click(screen.getByText("Photos for the cleaner"));

  const first = await screen.findByLabelText("Caption · Photo 1 of 8");
  expect(screen.queryByLabelText("Add photo")).toBeNull();
  expect(screen.queryByRole("button", { name: "Save caption" })).toBeNull();
  expect(screen.getByRole("button", { name: "Move up · Photo 1 of 8" })).toBeDisabled();
  expect(screen.getByRole("button", { name: "Move down · Photo 8 of 8" })).toBeDisabled();
  await waitFor(() => expect(getPropertyAccessPhoto).toHaveBeenCalledTimes(8));

  const captioned = [{ ...photos[0], caption: "Side gate" }, ...photos.slice(1)];
  editPropertyAccessPhoto.mockResolvedValueOnce(captioned);
  await user.type(first, " Side gate ");
  await user.click(screen.getByRole("button", { name: "Save caption" }));
  expect(editPropertyAccessPhoto).toHaveBeenCalledWith({ propertyId: "house", photoId: photos[0].id, caption: " Side gate " });
  await waitFor(() => expect(screen.queryByRole("button", { name: "Save caption" })).toBeNull());
  expect(screen.getByLabelText("Caption · Photo 1 of 8")).toHaveValue("Side gate");

  editPropertyAccessPhoto.mockResolvedValueOnce([captioned[1], captioned[0], ...captioned.slice(2)]);
  await user.click(screen.getByRole("button", { name: "Move down · Photo 1 of 8" }));
  expect(editPropertyAccessPhoto).toHaveBeenLastCalledWith({ propertyId: "house", photoId: photos[0].id, position: 1 });
  await waitFor(() => expect(screen.getByLabelText("Caption · Photo 2 of 8")).toHaveValue("Side gate"));
  // Moving a photo keeps its picture: no photo is downloaded again.
  expect(getPropertyAccessPhoto).toHaveBeenCalledTimes(8);

  editPropertyAccessPhoto.mockRejectedValueOnce(Object.assign(new Error("gone"), { code: "functions/not-found" }));
  listPropertyAccessPhotos.mockResolvedValue(captioned.slice(1));
  await user.click(screen.getByRole("button", { name: "Move up · Photo 2 of 8" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Another change was saved first");
  expect(await screen.findByLabelText("Caption · Photo 7 of 7")).toBeVisible();
});
