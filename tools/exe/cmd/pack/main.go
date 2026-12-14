// Pure-Go packager for 《夜班 · 67超市》 standalone Windows EXE.
// 1. Packs runtime game files into tools/exe/assets.zip (skipping unused AI product drafts).
// 2. Generates a crisp multi-resolution custom icon (nightshift.ico).
// 3. Writes tools/exe/rsrc_windows_amd64.syso containing the icon and PerMonitorV2 DPI manifest.
package main

import (
	"archive/zip"
	"bytes"
	"encoding/binary"
	"fmt"
	"image"
	"image/color"
	"image/png"
	"io/fs"
	"math"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strings"
)

var skipAIProd = regexp.MustCompile(`(?i)^prod_0[1-6]\.jpg$`)

func main() {
	exeDir, err := os.Getwd()
	if err != nil {
		fatalf("getwd: %v", err)
	}
	rootDir := filepath.Clean(filepath.Join(exeDir, "..", ".."))
	if _, err := os.Stat(filepath.Join(rootDir, "index.html")); err != nil {
		fatalf("index.html not found at %s (run from tools/exe)", rootDir)
	}

	zipPath := filepath.Join(exeDir, "assets.zip")
	count, totalBytes, err := buildAssetsZip(rootDir, zipPath)
	if err != nil {
		fatalf("build assets.zip: %v", err)
	}
	fmt.Printf("已打包游戏资源：%d 个文件 -> %s (%.2f MB)\n", count, zipPath, float64(totalBytes)/(1024*1024))

	icoPath := filepath.Join(exeDir, "nightshift.ico")
	iconImgs, icoBytes, err := buildIcon()
	if err != nil {
		fatalf("build icon: %v", err)
	}
	if err := os.WriteFile(icoPath, icoBytes, 0644); err != nil {
		fatalf("write icon: %v", err)
	}

	sysoPath := filepath.Join(exeDir, "rsrc_windows_amd64.syso")
	if err := writeSyso(sysoPath, iconImgs, appManifest); err != nil {
		fatalf("write syso: %v", err)
	}
	fmt.Printf("已生成图标与高分屏清单：%s\n", sysoPath)
}

func fatalf(format string, args ...any) {
	fmt.Fprintf(os.Stderr, "错误: "+format+"\n", args...)
	os.Exit(1)
}

func buildAssetsZip(rootDir, outPath string) (int, int64, error) {
	f, err := os.Create(outPath)
	if err != nil {
		return 0, 0, err
	}
	defer f.Close()

	zw := zip.NewWriter(f)
	count := 0

	addFile := func(rel string, compress bool) error {
		full := filepath.Join(rootDir, filepath.FromSlash(rel))
		data, err := os.ReadFile(full)
		if err != nil {
			return err
		}
		hdr := &zip.FileHeader{
			Name:   rel,
			Method: zip.Store,
		}
		if compress {
			hdr.Method = zip.Deflate
		}
		w, err := zw.CreateHeader(hdr)
		if err != nil {
			return err
		}
		if _, err := w.Write(data); err != nil {
			return err
		}
		count++
		return nil
	}

	// Core entry files
	for _, rel := range []string{"index.html", "three.min.js"} {
		if err := addFile(rel, true); err != nil {
			return 0, 0, err
		}
	}

	// All JS modules
	err = filepath.WalkDir(filepath.Join(rootDir, "js"), func(p string, d fs.DirEntry, walkErr error) error {
		if walkErr != nil {
			return walkErr
		}
		if !d.Type().IsRegular() || !strings.HasSuffix(strings.ToLower(d.Name()), ".js") {
			return nil
		}
		rel, err := filepath.Rel(rootDir, p)
		if err != nil {
			return err
		}
		return addFile(filepath.ToSlash(rel), true)
	})
	if err != nil {
		return 0, 0, err
	}

	// Walk assets/ (tex, tex/real_prod, audio)
	assetsDir := filepath.Join(rootDir, "assets")
	if st, err := os.Stat(assetsDir); err == nil && st.IsDir() {
		err = filepath.WalkDir(assetsDir, func(p string, d fs.DirEntry, walkErr error) error {
			if walkErr != nil {
				return walkErr
			}
			relFromRoot, err := filepath.Rel(rootDir, p)
			if err != nil {
				return err
			}
			rel := filepath.ToSlash(relFromRoot)
			if d.IsDir() {
				// Skip dev-only TTS directory (only used locally with ?devvoice=1)
				if rel == "assets/voice_dev" {
					return filepath.SkipDir
				}
				return nil
			}
			base := d.Name()
			// Skip unused AI product drafts in assets/tex/
			if filepath.ToSlash(filepath.Dir(rel)) == "assets/tex" && skipAIProd.MatchString(base) {
				return nil
			}
			ext := strings.ToLower(filepath.Ext(base))
			switch ext {
			case ".jpg", ".jpeg", ".png", ".webp", ".mp3", ".ogg", ".wav":
				return addFile(rel, false)
			case ".glb", ".gltf", ".bin", ".json", ".txt", ".css", ".svg":
				return addFile(rel, true)
			}
			return nil
		})
		if err != nil {
			return 0, 0, err
		}
	}

	if err := zw.Close(); err != nil {
		return 0, 0, err
	}
	st, err := f.Stat()
	if err != nil {
		return 0, 0, err
	}
	return count, st.Size(), nil
}

// ---------- Custom Icon Generator ("24H" rainy convenience-store neon sign) ----------

type iconFrame struct {
	size int
	png  []byte
}

func buildIcon() ([]iconFrame, []byte, error) {
	sizes := []int{256, 48, 32, 16}
	frames := make([]iconFrame, 0, len(sizes))
	for _, sz := range sizes {
		img := renderIcon(sz)
		var buf bytes.Buffer
		if err := png.Encode(&buf, img); err != nil {
			return nil, nil, err
		}
		frames = append(frames, iconFrame{size: sz, png: buf.Bytes()})
	}

	// Build .ico container (PNG-in-ICO format supported since Windows Vista)
	var ico bytes.Buffer
	_ = binary.Write(&ico, binary.LittleEndian, uint16(0))           // Reserved
	_ = binary.Write(&ico, binary.LittleEndian, uint16(1))           // Type: ICO
	_ = binary.Write(&ico, binary.LittleEndian, uint16(len(frames))) // Count

	offset := uint32(6 + 16*len(frames))
	for _, fr := range frames {
		dim := byte(fr.size)
		if fr.size >= 256 {
			dim = 0
		}
		ico.WriteByte(dim)                                      // Width
		ico.WriteByte(dim)                                      // Height
		ico.WriteByte(0)                                        // ColorCount
		ico.WriteByte(0)                                        // Reserved
		_ = binary.Write(&ico, binary.LittleEndian, uint16(1))  // Planes
		_ = binary.Write(&ico, binary.LittleEndian, uint16(32)) // BitCount
		_ = binary.Write(&ico, binary.LittleEndian, uint32(len(fr.png)))
		_ = binary.Write(&ico, binary.LittleEndian, offset)
		offset += uint32(len(fr.png))
	}
	for _, fr := range frames {
		ico.Write(fr.png)
	}
	return frames, ico.Bytes(), nil
}

func renderIcon(size int) *image.NRGBA {
	// Render at 256x256 then box-downsample for crisp anti-aliasing at small sizes.
	const hi = 256
	src := image.NewNRGBA(image.Rect(0, 0, hi, hi))

	// Background: dark rainy midnight tile with subtle teal-green convenience store glow & crimson alarm edge
	for y := 0; y < hi; y++ {
		for x := 0; x < hi; x++ {
			fx := (float64(x) + 0.5) / hi
			fy := (float64(y) + 0.5) / hi

			// Rounded square SDF
			rx := math.Abs(fx-0.5) - 0.36
			ry := math.Abs(fy-0.5) - 0.36
			outside := math.Hypot(math.Max(rx, 0), math.Max(ry, 0)) + math.Min(math.Max(rx, ry), 0) - 0.11
			alpha := clamp01(0.5 - outside*hi*0.8)
			if alpha <= 0 {
				continue
			}

			// Base dark slate gradient
			r := 7.0 + (1-fy)*8.0
			g := 11.0 + (1-fy)*12.0
			b := 15.0 + (1-fy)*14.0

			// Subtle eerie crimson neon glow centered on "24H"
			dRed := math.Hypot((fx-0.50)*1.15, (fy-0.53)*1.45)
			redGlow := math.Exp(-dRed * dRed * 6.5)
			r += redGlow * 125.0
			g += redGlow * 22.0
			b += redGlow * 18.0

			// Faint cold fluorescent convenience store strip at top
			dTop := math.Abs(fy - 0.19)
			if fx > 0.12 && fx < 0.88 && dTop < 0.09 {
				strip := math.Exp(-dTop * dTop * 900.0)
				r += strip * 150.0
				g += strip * 215.0
				b += strip * 198.0
			}

			// Subtle inner border frame
			borderDist := math.Abs(outside + 0.015)
			if borderDist < 0.008 {
				k := 1.0 - borderDist/0.008
				r += k * 45.0
				g += k * 62.0
				b += k * 60.0
			}

			// Faint rain streaks
			rainPhase := math.Mod(fx*17.0+fy*3.5, 1.0)
			if rainPhase < 0.025 && fy > 0.24 && fy < 0.88 {
				r += 16
				g += 24
				b += 26
			}

			src.SetNRGBA(x, y, color.NRGBA{
				R: clampByte(r),
				G: clampByte(g),
				B: clampByte(b),
				A: clampByte(alpha * 255.0),
			})
		}
	}

	// Draw crisp glowing "24H" in 7-segment / blocky neon LED strokes
	drawNeonRect := func(x0, y0, x1, y1 float64, core, glow color.NRGBA) {
		ix0 := maxInt(0, int((x0-0.06)*hi))
		ix1 := minInt(hi-1, int((x1+0.06)*hi))
		iy0 := maxInt(0, int((y0-0.06)*hi))
		iy1 := minInt(hi-1, int((y1+0.06)*hi))
		cx := (x0 + x1) * 0.5
		cy := (y0 + y1) * 0.5
		hx := (x1 - x0) * 0.5
		hy := (y1 - y0) * 0.5
		for y := iy0; y <= iy1; y++ {
			fy := (float64(y) + 0.5) / hi
			for x := ix0; x <= ix1; x++ {
				fx := (float64(x) + 0.5) / hi
				dx := math.Max(math.Abs(fx-cx)-hx, 0)
				dy := math.Max(math.Abs(fy-cy)-hy, 0)
				d := math.Hypot(dx, dy)
				dst := src.NRGBAAt(x, y)
				if dst.A == 0 {
					continue
				}
				if d <= 0.004 {
					src.SetNRGBA(x, y, blendOver(dst, core))
				} else if d < 0.055 {
					k := math.Exp(-d * d * 1200.0)
					gcol := color.NRGBA{R: glow.R, G: glow.G, B: glow.B, A: clampByte(k * float64(glow.A))}
					src.SetNRGBA(x, y, blendAdd(dst, gcol))
				}
			}
		}
	}

	neonCore := color.NRGBA{R: 255, G: 96, B: 78, A: 255}
	neonGlow := color.NRGBA{R: 255, G: 44, B: 30, A: 170}
	t := 0.044 // stroke thickness

	// "2" : x in [0.16, 0.37], y in [0.36, 0.72]
	drawNeonRect(0.16, 0.36, 0.37, 0.36+t, neonCore, neonGlow) // top
	drawNeonRect(0.37-t, 0.36, 0.37, 0.54+t*0.5, neonCore, neonGlow)
	drawNeonRect(0.16, 0.54-t*0.5, 0.37, 0.54+t*0.5, neonCore, neonGlow)
	drawNeonRect(0.16, 0.54-t*0.5, 0.16+t, 0.72, neonCore, neonGlow)
	drawNeonRect(0.16, 0.72-t, 0.37, 0.72, neonCore, neonGlow)

	// "4" : x in [0.42, 0.61], y in [0.36, 0.72]
	drawNeonRect(0.42, 0.36, 0.42+t, 0.56+t*0.4, neonCore, neonGlow)
	drawNeonRect(0.42, 0.54-t*0.4, 0.61, 0.54+t*0.6, neonCore, neonGlow)
	drawNeonRect(0.61-t, 0.36, 0.61, 0.72, neonCore, neonGlow)

	// "H" : x in [0.66, 0.85], y in [0.36, 0.72]
	drawNeonRect(0.66, 0.36, 0.66+t, 0.72, neonCore, neonGlow)
	drawNeonRect(0.85-t, 0.36, 0.85, 0.72, neonCore, neonGlow)
	drawNeonRect(0.66, 0.54-t*0.5, 0.85, 0.54+t*0.5, neonCore, neonGlow)

	// Small glowing status LED dot at bottom right (convenience store CCTV REC feel)
	drawNeonRect(0.17, 0.80, 0.84, 0.822, color.NRGBA{R: 130, G: 215, B: 185, A: 210}, color.NRGBA{R: 60, G: 190, B: 155, A: 120})

	if size == hi {
		return src
	}
	return downsample(src, size, size)
}

func downsample(src *image.NRGBA, w, h int) *image.NRGBA {
	dst := image.NewNRGBA(image.Rect(0, 0, w, h))
	sw, sh := src.Bounds().Dx(), src.Bounds().Dy()
	for y := 0; y < h; y++ {
		sy0 := y * sh / h
		sy1 := (y + 1) * sh / h
		if sy1 <= sy0 {
			sy1 = sy0 + 1
		}
		for x := 0; x < w; x++ {
			sx0 := x * sw / w
			sx1 := (x + 1) * sw / w
			if sx1 <= sx0 {
				sx1 = sx0 + 1
			}
			var r, g, b, a float64
			var n float64
			for sy := sy0; sy < sy1; sy++ {
				for sx := sx0; sx < sx1; sx++ {
					c := src.NRGBAAt(sx, sy)
					af := float64(c.A) / 255.0
					r += float64(c.R) * af
					g += float64(c.G) * af
					b += float64(c.B) * af
					a += af
					n++
				}
			}
			if a > 0 {
				dst.SetNRGBA(x, y, color.NRGBA{
					R: clampByte(r / a),
					G: clampByte(g / a),
					B: clampByte(b / a),
					A: clampByte((a / n) * 255.0),
				})
			}
		}
	}
	return dst
}

func blendOver(dst, src color.NRGBA) color.NRGBA {
	sa := float64(src.A) / 255.0
	da := float64(dst.A) / 255.0
	oa := sa + da*(1-sa)
	if oa <= 0 {
		return color.NRGBA{}
	}
	return color.NRGBA{
		R: clampByte((float64(src.R)*sa + float64(dst.R)*da*(1-sa)) / oa),
		G: clampByte((float64(src.G)*sa + float64(dst.G)*da*(1-sa)) / oa),
		B: clampByte((float64(src.B)*sa + float64(dst.B)*da*(1-sa)) / oa),
		A: clampByte(oa * 255.0),
	}
}

func blendAdd(dst, add color.NRGBA) color.NRGBA {
	k := float64(add.A) / 255.0
	return color.NRGBA{
		R: clampByte(float64(dst.R) + float64(add.R)*k),
		G: clampByte(float64(dst.G) + float64(add.G)*k),
		B: clampByte(float64(dst.B) + float64(add.B)*k),
		A: dst.A,
	}
}

func clamp01(v float64) float64 {
	if v < 0 {
		return 0
	}
	if v > 1 {
		return 1
	}
	return v
}

func clampByte(v float64) byte {
	if v < 0 {
		return 0
	}
	if v > 255 {
		return 255
	}
	return byte(v + 0.5)
}

func minInt(a, b int) int {
	if a < b {
		return a
	}
	return b
}

func maxInt(a, b int) int {
	if a > b {
		return a
	}
	return b
}

// ---------- Windows PerMonitorV2 Manifest ----------

const appManifest = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<assembly xmlns="urn:schemas-microsoft-com:asm.v1" manifestVersion="1.0">
  <assemblyIdentity version="1.0.0.0" processorArchitecture="amd64" name="NightShift.ConvenienceStore" type="win32"/>
  <description>夜班 · 67超市</description>
  <trustInfo xmlns="urn:schemas-microsoft-com:asm.v3">
    <security>
      <requestedPrivileges>
        <requestedExecutionLevel level="asInvoker" uiAccess="false"/>
      </requestedPrivileges>
    </security>
  </trustInfo>
  <compatibility xmlns="urn:schemas-microsoft-com:compatibility.v1">
    <application>
      <supportedOS Id="{8e0f7a12-bfb3-4fe8-b9a5-48fd50a15a9a}"/>
      <supportedOS Id="{1f676c76-80e1-4239-95bb-83d0f6d0da78}"/>
      <supportedOS Id="{4a2f28e3-53b9-4441-ba9c-d69d4a4a6e38}"/>
    </application>
  </compatibility>
  <application xmlns="urn:schemas-microsoft-com:asm.v3">
    <windowsSettings>
      <dpiAware xmlns="http://schemas.microsoft.com/SMI/2005/WindowsSettings">true/pm</dpiAware>
      <dpiAwareness xmlns="http://schemas.microsoft.com/SMI/2016/WindowsSettings">PerMonitorV2</dpiAwareness>
    </windowsSettings>
  </application>
</assembly>
`

// ---------- Pure-Go x64 COFF .rsrc (.syso) Writer ----------

type rsrcItem struct {
	resType uint32
	resID   uint32
	langID  uint32
	data    []byte
}

func buildGroupIconResource(frames []iconFrame) []byte {
	var buf bytes.Buffer
	_ = binary.Write(&buf, binary.LittleEndian, uint16(0))           // Reserved
	_ = binary.Write(&buf, binary.LittleEndian, uint16(1))           // Type: Icon
	_ = binary.Write(&buf, binary.LittleEndian, uint16(len(frames))) // Count
	for i, fr := range frames {
		dim := byte(fr.size)
		if fr.size >= 256 {
			dim = 0
		}
		buf.WriteByte(dim)
		buf.WriteByte(dim)
		buf.WriteByte(0)
		buf.WriteByte(0)
		_ = binary.Write(&buf, binary.LittleEndian, uint16(1))           // Planes
		_ = binary.Write(&buf, binary.LittleEndian, uint16(32))          // BitCount
		_ = binary.Write(&buf, binary.LittleEndian, uint32(len(fr.png))) // BytesInRes
		_ = binary.Write(&buf, binary.LittleEndian, uint16(i+1))         // nID (matches RT_ICON IDs)
	}
	return buf.Bytes()
}

func writeSyso(outPath string, frames []iconFrame, manifest string) error {
	var items []rsrcItem
	for i, fr := range frames {
		items = append(items, rsrcItem{
			resType: 3, // RT_ICON
			resID:   uint32(i + 1),
			langID:  0x0409,
			data:    fr.png,
		})
	}
	items = append(items, rsrcItem{
		resType: 14, // RT_GROUP_ICON
		resID:   1,
		langID:  0x0409,
		data:    buildGroupIconResource(frames),
	})
	items = append(items, rsrcItem{
		resType: 24, // RT_MANIFEST
		resID:   1,
		langID:  0x0409,
		data:    []byte(manifest),
	})

	rsrcBytes, relocOffsets := buildRsrcSection(items)
	coff := buildCoffAMD64(rsrcBytes, relocOffsets)
	return os.WriteFile(outPath, coff, 0644)
}

func buildRsrcSection(items []rsrcItem) ([]byte, []uint32) {
	// Group by resType -> resID -> []item (sorted ascending by ID per PE spec)
	typeMap := map[uint32]map[uint32][]rsrcItem{}
	for _, it := range items {
		if typeMap[it.resType] == nil {
			typeMap[it.resType] = map[uint32][]rsrcItem{}
		}
		typeMap[it.resType][it.resID] = append(typeMap[it.resType][it.resID], it)
	}
	var types []uint32
	for t := range typeMap {
		types = append(types, t)
	}
	sort.Slice(types, func(i, j int) bool { return types[i] < types[j] })

	// Compute exact layout sizes so offsets are known upfront.
	// Level 1 directory: 16 + 8*len(types)
	l1Size := 16 + 8*len(types)
	l2Offsets := map[uint32]int{}
	l3Offsets := map[[2]uint32]int{}

	cur := l1Size
	for _, t := range types {
		l2Offsets[t] = cur
		cur += 16 + 8*len(typeMap[t])
	}
	for _, t := range types {
		var ids []uint32
		for id := range typeMap[t] {
			ids = append(ids, id)
		}
		sort.Slice(ids, func(i, j int) bool { return ids[i] < ids[j] })
		for _, id := range ids {
			l3Offsets[[2]uint32{t, id}] = cur
			cur += 16 + 8*len(typeMap[t][id])
		}
	}

	// Collect leaf items in deterministic order
	type leaf struct {
		item        rsrcItem
		entryOffset int
		dataOffset  int
	}
	var leaves []*leaf
	leafLookup := map[[3]uint32]*leaf{}
	for _, t := range types {
		var ids []uint32
		for id := range typeMap[t] {
			ids = append(ids, id)
		}
		sort.Slice(ids, func(i, j int) bool { return ids[i] < ids[j] })
		for _, id := range ids {
			list := typeMap[t][id]
			sort.Slice(list, func(i, j int) bool { return list[i].langID < list[j].langID })
			for _, it := range list {
				lf := &leaf{item: it, entryOffset: cur}
				cur += 16 // IMAGE_RESOURCE_DATA_ENTRY
				leaves = append(leaves, lf)
				leafLookup[[3]uint32{it.resType, it.resID, it.langID}] = lf
			}
		}
	}

	// Align payloads to 4 bytes
	for _, lf := range leaves {
		cur = (cur + 3) &^ 3
		lf.dataOffset = cur
		cur += len(lf.item.data)
	}
	totalSize := (cur + 3) &^ 3
	buf := make([]byte, totalSize)

	writeDir := func(off int, entries [][2]uint32) {
		binary.LittleEndian.PutUint16(buf[off+12:], 0)                    // NumberOfNamedEntries
		binary.LittleEndian.PutUint16(buf[off+14:], uint16(len(entries))) // NumberOfIdEntries
		for i, e := range entries {
			binary.LittleEndian.PutUint32(buf[off+16+i*8:], e[0])
			binary.LittleEndian.PutUint32(buf[off+16+i*8+4:], e[1])
		}
	}

	// Level 1
	l1Entries := make([][2]uint32, 0, len(types))
	for _, t := range types {
		l1Entries = append(l1Entries, [2]uint32{t, 0x80000000 | uint32(l2Offsets[t])})
	}
	writeDir(0, l1Entries)

	// Level 2 & Level 3
	for _, t := range types {
		var ids []uint32
		for id := range typeMap[t] {
			ids = append(ids, id)
		}
		sort.Slice(ids, func(i, j int) bool { return ids[i] < ids[j] })
		l2Entries := make([][2]uint32, 0, len(ids))
		for _, id := range ids {
			l2Entries = append(l2Entries, [2]uint32{id, 0x80000000 | uint32(l3Offsets[[2]uint32{t, id}])})
			list := typeMap[t][id]
			sort.Slice(list, func(i, j int) bool { return list[i].langID < list[j].langID })
			l3Entries := make([][2]uint32, 0, len(list))
			for _, it := range list {
				lf := leafLookup[[3]uint32{it.resType, it.resID, it.langID}]
				l3Entries = append(l3Entries, [2]uint32{it.langID, uint32(lf.entryOffset)})
			}
			writeDir(l3Offsets[[2]uint32{t, id}], l3Entries)
		}
		writeDir(l2Offsets[t], l2Entries)
	}

	// Data entries + relocations + payloads
	relocs := make([]uint32, 0, len(leaves))
	for _, lf := range leaves {
		binary.LittleEndian.PutUint32(buf[lf.entryOffset:], uint32(lf.dataOffset))
		binary.LittleEndian.PutUint32(buf[lf.entryOffset+4:], uint32(len(lf.item.data)))
		relocs = append(relocs, uint32(lf.entryOffset))
		copy(buf[lf.dataOffset:], lf.item.data)
	}

	return buf, relocs
}

func buildCoffAMD64(rsrcData []byte, relocs []uint32) []byte {
	const (
		fileHdrSize  = 20
		sectHdrSize  = 40
		relocSize    = 10
		symbolSize   = 18
		amd64Machine = 0x8664
		relAddr32NB  = 0x0003
	)
	rawOff := uint32(fileHdrSize + sectHdrSize)
	relocOff := rawOff + uint32(len(rsrcData))
	symOff := relocOff + uint32(len(relocs)*relocSize)

	var out bytes.Buffer

	// IMAGE_FILE_HEADER (20 bytes)
	_ = binary.Write(&out, binary.LittleEndian, uint16(amd64Machine)) // Machine
	_ = binary.Write(&out, binary.LittleEndian, uint16(1))            // NumberOfSections
	_ = binary.Write(&out, binary.LittleEndian, uint32(0))            // TimeDateStamp
	_ = binary.Write(&out, binary.LittleEndian, symOff)               // PointerToSymbolTable
	_ = binary.Write(&out, binary.LittleEndian, uint32(1))            // NumberOfSymbols
	_ = binary.Write(&out, binary.LittleEndian, uint16(0))            // SizeOfOptionalHeader
	_ = binary.Write(&out, binary.LittleEndian, uint16(0))            // Characteristics

	// IMAGE_SECTION_HEADER (40 bytes)
	out.Write([]byte{'.', 'r', 's', 'r', 'c', 0, 0, 0})
	_ = binary.Write(&out, binary.LittleEndian, uint32(0))             // VirtualSize
	_ = binary.Write(&out, binary.LittleEndian, uint32(0))             // VirtualAddress
	_ = binary.Write(&out, binary.LittleEndian, uint32(len(rsrcData))) // SizeOfRawData
	_ = binary.Write(&out, binary.LittleEndian, rawOff)                // PointerToRawData
	_ = binary.Write(&out, binary.LittleEndian, relocOff)              // PointerToRelocations
	_ = binary.Write(&out, binary.LittleEndian, uint32(0))             // PointerToLinenumbers
	_ = binary.Write(&out, binary.LittleEndian, uint16(len(relocs)))   // NumberOfRelocations
	_ = binary.Write(&out, binary.LittleEndian, uint16(0))             // NumberOfLinenumbers
	_ = binary.Write(&out, binary.LittleEndian, uint32(0x40000040))    // CNT_INITIALIZED_DATA | MEM_READ

	// Section raw data
	out.Write(rsrcData)

	// Relocations (IMAGE_REL_AMD64_ADDR32NB pointing to symbol 0 = .rsrc)
	for _, r := range relocs {
		_ = binary.Write(&out, binary.LittleEndian, r)
		_ = binary.Write(&out, binary.LittleEndian, uint32(0))
		_ = binary.Write(&out, binary.LittleEndian, uint16(relAddr32NB))
	}

	// Symbol 0: .rsrc static section symbol (18 bytes)
	out.Write([]byte{'.', 'r', 's', 'r', 'c', 0, 0, 0})
	_ = binary.Write(&out, binary.LittleEndian, uint32(0)) // Value
	_ = binary.Write(&out, binary.LittleEndian, int16(1))  // SectionNumber (1-based)
	_ = binary.Write(&out, binary.LittleEndian, uint16(0)) // Type
	out.WriteByte(3)                                       // StorageClass: IMAGE_SYM_CLASS_STATIC
	out.WriteByte(0)                                       // NumberOfAuxSymbols

	// Empty string table (4 bytes = length including itself)
	_ = binary.Write(&out, binary.LittleEndian, uint32(4))

	return out.Bytes()
}
