package generator

import "base:runtime"
import "core:crypto/sha2"
import "core:encoding/hex"
import "core:encoding/json"
import "core:fmt"
import "core:os"
import "core:strings"

// Keep the paths and hashes from the last build outside the published tree.
// Without a manifest we can recognise identical pages but cannot retire any.
ARTICLE_MANIFEST :: "content-temp/article-pages.json"

page_hash :: proc(page: string, allocator: runtime.Allocator) -> string {
	ctx: sha2.Context_256
	digest: [sha2.DIGEST_SIZE_256]byte
	sha2.init_256(&ctx)
	sha2.update(&ctx, transmute([]byte)page)
	sha2.final(&ctx, digest[:])
	return string(hex.encode(digest[:], allocator))
}

// Only a single slug under /draft/ or /article/YYYY/MM/DD/ can own an index.
// Check every component so a symlink or junction cannot redirect cleanup.
article_page_status :: proc(path: string, allocator: runtime.Allocator) -> (exists, safe: bool) {
	parts := strings.split(path, "/", allocator)
	if len(parts) == 7 && parts[1] == "article" {
		for part, i in parts[2:5] {
			if len(part) != (4 if i == 0 else 2) do return false, false
			for c in part {
				if c < '0' || c > '9' do return false, false
			}
		}
	} else if len(parts) != 4 || parts[1] != "draft" {
		return false, false
	}
	slug := parts[len(parts)-2]
	if parts[0] != PUBLIC_PREFIX || parts[len(parts)-1] != "index.html" ||
	   slug == "" || strings.has_suffix(slug, ".") || strings.has_suffix(slug, " ") ||
	   strings.index_any(slug, "\\:\x00") >= 0 {
		return false, false
	}

	end := 0
	for part in parts {
		end += len(part)
		fi, err := os.lstat(path[:end], allocator)
		if err == .Not_Exist do return false, true
		if err != nil do return false, false
		if end == len(path) do return true, fi.type == .Regular
		if fi.type != .Directory do return false, false
		end += 1
	}
	return false, false
}

// Never infer ownership from a date, a slug, or the presence of an index.html.
// A manual edit, even to a previously generated page, relinquishes ownership.
@(require_results)
retire_article_page :: proc(path, hash: string, website: ^Website) -> bool {
	allocator := website.scratch_allocator
	exists, safe := article_page_status(path, allocator)
	if !safe {
		fmt.eprintln("Skipping unsafe article path:", path)
		return true
	}
	if !exists do return true
	url := path[len(PUBLIC_PREFIX):]
	if url in website.aliases || strings.trim_suffix(url, "index.html") in website.aliases {
		return true
	}
	old, err := os.read_entire_file(path, allocator)
	if err != nil {
		fmt.eprintln("Could not check", path, err)
		return false
	}
	if page_hash(string(old), allocator) != hash {
		fmt.eprintln("Keeping modified article:", path)
		return true
	}
	if remove_err := os.remove(path); remove_err != nil {
		fmt.eprintln("Could not remove", path, remove_err)
		return false
	}
	fmt.println("[removed] ", path)
	_ = os.remove(os.dir(path)) // Only succeeds if the slug directory is empty.
	return true
}

@(require_results)
write_article_pages :: proc(website: ^Website) -> bool {
	allocator := website.scratch_allocator
	previous, current: map[string]string
	current.allocator = allocator
	data, err := os.read_entire_file(ARTICLE_MANIFEST, allocator)
	if err == nil {
		if json.unmarshal(data, &previous, allocator=allocator) != nil {
			fmt.eprintln("Invalid article manifest:", ARTICLE_MANIFEST)
			return false
		}
	} else if err != .Not_Exist {
		fmt.eprintln("Could not read", ARTICLE_MANIFEST, err)
		return false
	}

	// Write all new pages before retiring any old ones. Series links are final now.
	for path, page in website.article_pages {
		exists, safe := article_page_status(path, allocator)
		if !safe {
			fmt.eprintln("Unsafe article path:", path)
			return false
		}
		current[path] = page_hash(page, allocator)
		if exists {
			old, read_err := os.read_entire_file(path, allocator)
			if read_err != nil {
				fmt.eprintln("Could not read", path, read_err)
				return false
			}
			if string(old) == page do continue
			if page_hash(string(old), allocator) != previous[path] {
				fmt.eprintln("Refusing to overwrite an unrecognised or modified article:", path)
				return false
			}
		}
		_ = os.make_directory_all(os.dir(path))
		if write_err := os.write_entire_file(path, page); write_err != nil {
			fmt.eprintln("Could not write", path, write_err)
			return false
		}
	}

	// Prepare the replacement before cleanup so we can retry from the old
	// manifest if writing the new one or retiring a page fails.
	encoded, encode_err := json.marshal(current, {pretty = true, sort_maps_by_key = true}, allocator)
	if encode_err != nil {
		fmt.eprintln("Could not encode", ARTICLE_MANIFEST, encode_err)
		return false
	}
	_ = os.make_directory_all(os.dir(ARTICLE_MANIFEST))
	file, open_err := os.create_temp_file(os.dir(ARTICLE_MANIFEST), "article-pages-*.tmp")
	if open_err != nil {
		fmt.eprintln("Could not create article manifest:", open_err)
		return false
	}
	tmp := strings.clone(os.name(file), allocator)
	installed := false
	defer if !installed {
		_ = os.remove(tmp)
	}
	n, write_err := os.write(file, encoded)
	close_err := os.close(file)
	if write_err != nil || n != len(encoded) || close_err != nil {
		fmt.eprintln("Could not write", tmp)
		return false
	}
	for path, hash in previous {
		if path not_in current {
			retire_article_page(path, hash, website) or_return
		}
	}
	if rename_err := os.rename(tmp, ARTICLE_MANIFEST); rename_err != nil {
		fmt.eprintln("Could not replace", ARTICLE_MANIFEST, rename_err)
		return false
	}
	installed = true
	return true
}
