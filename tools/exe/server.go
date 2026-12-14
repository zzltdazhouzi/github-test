//go:build windows && amd64

package main

import (
	"archive/zip"
	"bufio"
	"bytes"
	"context"
	"crypto/sha1"
	_ "embed"
	"encoding/base64"
	"encoding/binary"
	"encoding/json"
	"fmt"
	"io"
	"net"
	"net/http"
	"os"
	"path"
	"path/filepath"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"
	"unicode/utf8"
)

//go:embed assets.zip
var embeddedAssetsZip []byte

//go:embed nightshift.ico
var embeddedFavicon []byte

type assetEntry struct {
	file   *zip.File
	offset int64 // >= 0 when stored uncompressed (zero-copy slice into embeddedAssetsZip)
	size   int64
}

type wsClient struct {
	id, name, skin, role string
	conn                 net.Conn
	out                  chan wsFrame
	done                 chan struct{}
	stopOnce             sync.Once
}

type localServer struct {
	srv      *http.Server
	mux      *http.ServeMux
	baseURL  string
	port     int
	exeDir   string
	entries  map[string]assetEntry
	bootTime time.Time
	onHit    func(rel string, status int)

	mu      sync.Mutex
	lanLns  []net.Listener
	hosting bool
	lanAddr string
	hostID  string
	peers   map[string]*wsClient
	seq     int
}

var mimeTypes = map[string]string{
	".glb":  "model/gltf-binary",
	".gltf": "model/gltf+json",
	".bin":  "application/octet-stream",
	".html": "text/html; charset=utf-8",
	".js":   "application/javascript; charset=utf-8",
	".css":  "text/css; charset=utf-8",
	".jpg":  "image/jpeg",
	".jpeg": "image/jpeg",
	".png":  "image/png",
	".webp": "image/webp",
	".svg":  "image/svg+xml",
	".mp3":  "audio/mpeg",
	".ogg":  "audio/ogg",
	".wav":  "audio/wav",
	".json": "application/json; charset=utf-8",
	".txt":  "text/plain; charset=utf-8",
}

func startLocalServer(onHit func(string, int)) (*localServer, error) {
	zr, err := zip.NewReader(bytes.NewReader(embeddedAssetsZip), int64(len(embeddedAssetsZip)))
	if err != nil {
		return nil, fmt.Errorf("open embedded assets: %w", err)
	}

	entries := make(map[string]assetEntry, len(zr.File))
	for _, f := range zr.File {
		name := strings.TrimPrefix(path.Clean("/"+f.Name), "/")
		ent := assetEntry{
			file:   f,
			offset: -1,
			size:   int64(f.UncompressedSize64),
		}
		if f.Method == zip.Store {
			if off, err := f.DataOffset(); err == nil {
				ent.offset = off
			}
		}
		entries[name] = ent
	}

	exePath, _ := os.Executable()
	exeDir := filepath.Dir(exePath)

	// Prefer a fixed loopback port so localStorage settings & saves persist across launches.
	ln, err := net.Listen("tcp", "127.0.0.1:24819")
	if err != nil {
		ln, err = net.Listen("tcp", "127.0.0.1:0")
		if err != nil {
			return nil, fmt.Errorf("listen loopback: %w", err)
		}
	}

	_, portStr, _ := net.SplitHostPort(ln.Addr().String())
	portNum, _ := strconv.Atoi(portStr)

	mux := http.NewServeMux()
	ls := &localServer{
		mux:      mux,
		baseURL:  "http://" + ln.Addr().String(),
		port:     portNum,
		exeDir:   exeDir,
		entries:  entries,
		bootTime: time.Now(),
		onHit:    onHit,
		peers:    make(map[string]*wsClient),
	}

	mux.HandleFunc("/api/netinfo", ls.handleNetInfo)
	mux.HandleFunc("/api/room/open", ls.handleRoomOpen)
	mux.HandleFunc("/api/room/close", ls.handleRoomClose)
	mux.HandleFunc("/ws", ls.handleWS)
	mux.HandleFunc("/", ls.handleRequest)

	ls.srv = &http.Server{
		Handler:           mux,
		ReadHeaderTimeout: 10 * time.Second,
	}

	go func() {
		_ = ls.srv.Serve(ln)
	}()

	return ls, nil
}

func (ls *localServer) handleRequest(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet && r.Method != http.MethodHead {
		http.Error(w, "Method Not Allowed", http.StatusMethodNotAllowed)
		return
	}

	clean := path.Clean("/" + r.URL.Path)
	rel := strings.TrimPrefix(clean, "/")
	if rel == "" {
		rel = "index.html"
	}

	if rel == "favicon.ico" {
		if ls.onHit != nil {
			ls.onHit("EMBED:"+rel, http.StatusOK)
		}
		w.Header().Set("Content-Type", "image/x-icon")
		w.Header().Set("Cache-Control", "public, max-age=86400")
		_, _ = w.Write(embeddedFavicon)
		return
	}

	ext := strings.ToLower(path.Ext(rel))
	ct := mimeTypes[ext]
	if ct == "" {
		ct = "application/octet-stream"
	}

	// Optional external override for assets/ placed next to 夜班.exe
	// (e.g. dropping assets/audio/radio.mp3 or assets/tex/real_prod/01.jpg beside the EXE).
	runtimeAsset := strings.HasPrefix(rel, "assets/models/") || strings.HasPrefix(rel, "assets/tex/") || strings.HasPrefix(rel, "assets/audio/") || strings.HasPrefix(rel, "assets/voice/")
	localVoiceAsset := isLoopback(r.RemoteAddr) && strings.HasPrefix(rel, "assets/voice_dev/")
	if (runtimeAsset || localVoiceAsset) && mimeTypes[ext] != "" && ls.exeDir != "" {
		diskPath := filepath.Join(ls.exeDir, filepath.FromSlash(rel))
		relCheck, err := filepath.Rel(ls.exeDir, diskPath)
		if err == nil && !strings.HasPrefix(relCheck, "..") {
			if st, err := os.Stat(diskPath); err == nil && !st.IsDir() {
				if ls.onHit != nil {
					ls.onHit("DISK:"+rel, http.StatusOK)
				}
				w.Header().Set("Content-Type", ct)
				w.Header().Set("Cache-Control", "no-store")
				http.ServeFile(w, r, diskPath)
				return
			}
		}
	}

	ent, ok := ls.entries[rel]
	if !ok {
		if ls.onHit != nil {
			ls.onHit("MISS:"+rel, http.StatusNotFound)
		}
		http.NotFound(w, r)
		return
	}
	if ls.onHit != nil {
		ls.onHit("EMBED:"+rel, http.StatusOK)
	}

	w.Header().Set("Content-Type", ct)
	w.Header().Set("Cache-Control", "no-cache")

	// Zero-copy ServeContent for stored binary media (supports HTTP Range for MP3 audio).
	if ent.offset >= 0 && ent.offset+ent.size <= int64(len(embeddedAssetsZip)) {
		slice := embeddedAssetsZip[ent.offset : ent.offset+ent.size]
		http.ServeContent(w, r, path.Base(rel), ls.bootTime, bytes.NewReader(slice))
		return
	}

	// Deflate-compressed text/JS/HTML entries.
	rc, err := ent.file.Open()
	if err != nil {
		http.Error(w, "Internal Error", http.StatusInternalServerError)
		return
	}
	defer rc.Close()

	data, err := io.ReadAll(rc)
	if err != nil {
		http.Error(w, "Internal Error", http.StatusInternalServerError)
		return
	}
	http.ServeContent(w, r, path.Base(rel), ls.bootTime, bytes.NewReader(data))
}

func detectLanIPs() ([]string, string) {
	addrs, err := net.InterfaceAddrs()
	if err != nil {
		return nil, "127.0.0.1"
	}
	var ips []string
	seen := map[string]bool{}
	for _, a := range addrs {
		ipNet, ok := a.(*net.IPNet)
		if !ok || ipNet.IP == nil || ipNet.IP.IsLoopback() {
			continue
		}
		v4 := ipNet.IP.To4()
		if v4 == nil {
			continue
		}
		s := v4.String()
		if strings.HasPrefix(s, "169.254.") || seen[s] {
			continue
		}
		seen[s] = true
		ips = append(ips, s)
	}
	// Prioritize Radmin VPN (26.x.x.x), then 192.168.x.x, then 10.x.x.x
	sort.Slice(ips, func(i, j int) bool {
		ri := ipPriority(ips[i])
		rj := ipPriority(ips[j])
		if ri != rj {
			return ri < rj
		}
		return ips[i] < ips[j]
	})
	pref := "127.0.0.1"
	if len(ips) > 0 {
		pref = ips[0]
	}
	return ips, pref
}

func ipPriority(ip string) int {
	if strings.HasPrefix(ip, "26.") {
		return 0
	}
	if strings.HasPrefix(ip, "192.168.") {
		return 1
	}
	if strings.HasPrefix(ip, "10.") {
		return 2
	}
	return 3
}

func writeJSON(w http.ResponseWriter, code int, v interface{}) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(code)
	_ = json.NewEncoder(w).Encode(v)
}

func (ls *localServer) handleNetInfo(w http.ResponseWriter, r *http.Request) {
	ips, _ := detectLanIPs()
	ls.mu.Lock()
	addr, hosting := ls.lanAddr, ls.hosting
	ls.mu.Unlock()
	if addr == "" {
		addr = net.JoinHostPort("127.0.0.1", strconv.Itoa(ls.port))
	}
	writeJSON(w, http.StatusOK, map[string]interface{}{
		"ok": true, "ips": ips, "hosting": hosting, "addr": addr,
	})
}

func (ls *localServer) closeLanListenersLocked() {
	for _, ln := range ls.lanLns {
		_ = ln.Close()
	}
	ls.lanLns = nil
	ls.hosting = false
	ls.lanAddr = ""
	ls.hostID = ""
	for id, peer := range ls.peers {
		delete(ls.peers, id)
		peer.stop()
	}
}

func isLoopback(remote string) bool {
	ip, _, err := net.SplitHostPort(remote)
	return err == nil && net.ParseIP(ip).IsLoopback()
}

func roomRequest(w http.ResponseWriter, r *http.Request) bool {
	if r.Method != http.MethodPost {
		writeJSON(w, http.StatusMethodNotAllowed, map[string]interface{}{"ok": false})
		return false
	}
	if origin := r.Header.Get("Origin"); !isLoopback(r.RemoteAddr) || (origin != "" && origin != "http://"+r.Host) {
		writeJSON(w, http.StatusForbidden, map[string]interface{}{"ok": false, "error": "请在本机游戏页面管理房间"})
		return false
	}
	return true
}

func (ls *localServer) handleRoomOpen(w http.ResponseWriter, r *http.Request) {
	if !roomRequest(w, r) {
		return
	}
	ips, _ := detectLanIPs()
	ls.mu.Lock()
	defer ls.mu.Unlock()
	if ls.hostID != "" {
		writeJSON(w, http.StatusConflict, map[string]interface{}{"ok": false, "error": "已经有房主在游戏中"})
		return
	}
	if !ls.hosting {
		for _, ip := range ips {
			ln, err := net.Listen("tcp", net.JoinHostPort(ip, strconv.Itoa(ls.port)))
			if err != nil {
				ln, err = net.Listen("tcp", net.JoinHostPort(ip, "0"))
			}
			if err != nil {
				continue
			}
			ls.lanLns = append(ls.lanLns, ln)
			ls.lanAddr = ln.Addr().String()
			ls.hosting = true
			go func() { _ = ls.srv.Serve(ln) }()
			break
		}
	}
	if !ls.hosting {
		writeJSON(w, http.StatusServiceUnavailable, map[string]interface{}{"ok": false, "error": "没有可用于联机的局域网地址"})
		return
	}
	writeJSON(w, http.StatusOK, map[string]interface{}{"ok": true, "hosting": true, "addr": ls.lanAddr})
}

func (ls *localServer) handleRoomClose(w http.ResponseWriter, r *http.Request) {
	if !roomRequest(w, r) {
		return
	}
	ls.mu.Lock()
	ls.closeLanListenersLocked()
	ls.mu.Unlock()
	writeJSON(w, http.StatusOK, map[string]interface{}{"ok": true, "hosting": false})
}

const wsGUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11"
const maxMessage = 64 * 1024

type wsFrame struct {
	fin  bool
	op   byte
	data []byte
}

func (c *wsClient) stop() {
	c.stopOnce.Do(func() {
		close(c.done)
		_ = c.conn.Close()
	})
}

func (c *wsClient) enqueue(frame wsFrame) {
	select {
	case <-c.done:
	case c.out <- frame:
	default:
		c.stop()
	}
}

func (c *wsClient) writeLoop() {
	defer c.stop()
	for {
		select {
		case <-c.done:
			return
		case f := <-c.out:
			if err := writeWS(c.conn, f.op, f.data); err != nil {
				return
			}
		}
	}
}

func writeWS(conn net.Conn, op byte, data []byte) error {
	n := len(data)
	hdr := []byte{0x80 | op, byte(n)}
	if n >= 65536 {
		hdr = make([]byte, 10)
		hdr[0], hdr[1] = 0x80|op, 127
		binary.BigEndian.PutUint64(hdr[2:], uint64(n))
	} else if n >= 126 {
		hdr = []byte{0x80 | op, 126, byte(n >> 8), byte(n)}
	}
	_ = conn.SetWriteDeadline(time.Now().Add(2 * time.Second))
	if _, err := conn.Write(hdr); err != nil {
		return err
	}
	_, err := conn.Write(data)
	return err
}

func readWSFrame(br *bufio.Reader) (wsFrame, error) {
	var header [2]byte
	if _, err := io.ReadFull(br, header[:]); err != nil {
		return wsFrame{}, err
	}
	f := wsFrame{fin: header[0]&0x80 != 0, op: header[0] & 0xf}
	ln := uint64(header[1] & 0x7f)
	if header[0]&0x70 != 0 || header[1]&0x80 == 0 || (f.op >= 8 && (!f.fin || ln > 125)) {
		return wsFrame{}, fmt.Errorf("invalid frame header")
	}
	if ln == 126 {
		var ext [2]byte
		if _, err := io.ReadFull(br, ext[:]); err != nil {
			return wsFrame{}, err
		}
		ln = uint64(binary.BigEndian.Uint16(ext[:]))
	} else if ln == 127 {
		var ext [8]byte
		if _, err := io.ReadFull(br, ext[:]); err != nil {
			return wsFrame{}, err
		}
		ln = binary.BigEndian.Uint64(ext[:])
	}
	if ln > maxMessage {
		return wsFrame{}, fmt.Errorf("frame too large")
	}
	var mask [4]byte
	if _, err := io.ReadFull(br, mask[:]); err != nil {
		return wsFrame{}, err
	}
	f.data = make([]byte, int(ln))
	if _, err := io.ReadFull(br, f.data); err != nil {
		return wsFrame{}, err
	}
	for i := range f.data {
		f.data[i] ^= mask[i&3]
	}
	return f, nil
}

func wsJSON(value interface{}) wsFrame {
	data, _ := json.Marshal(value)
	return wsFrame{op: 1, data: data}
}

func memberInfo(p *wsClient) map[string]string {
	return map[string]string{"id": p.id, "name": p.name, "skin": p.skin, "role": p.role}
}

func headerHasToken(value, token string) bool {
	for _, part := range strings.Split(value, ",") {
		if strings.EqualFold(strings.TrimSpace(part), token) {
			return true
		}
	}
	return false
}

func clientText(value, fallback string, limit int) string {
	value = strings.TrimSpace(value)
	if value == "" {
		return fallback
	}
	runes := []rune(value)
	if len(runes) > limit {
		runes = runes[:limit]
	}
	return string(runes)
}

func (ls *localServer) handleWS(w http.ResponseWriter, r *http.Request) {
	key := strings.TrimSpace(r.Header.Get("Sec-WebSocket-Key"))
	keyBytes, err := base64.StdEncoding.DecodeString(key)
	if err != nil || len(keyBytes) != 16 || r.Method != http.MethodGet ||
		!headerHasToken(r.Header.Get("Connection"), "upgrade") ||
		!strings.EqualFold(r.Header.Get("Upgrade"), "websocket") || r.Header.Get("Sec-WebSocket-Version") != "13" {
		http.Error(w, "Expected WebSocket", http.StatusBadRequest)
		return
	}
	hj, ok := w.(http.Hijacker)
	if !ok {
		http.Error(w, "Hijack Unsupported", http.StatusInternalServerError)
		return
	}
	conn, brw, err := hj.Hijack()
	if err != nil {
		return
	}
	defer conn.Close()
	h := sha1.Sum([]byte(key + wsGUID))
	accept := base64.StdEncoding.EncodeToString(h[:])
	_ = conn.SetWriteDeadline(time.Now().Add(2 * time.Second))
	resp := "HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: " + accept + "\r\n\r\n"
	if _, err := conn.Write([]byte(resp)); err != nil {
		return
	}

	q := r.URL.Query()
	wantHost := q.Get("role") == "host"
	ls.mu.Lock()
	reason := ""
	switch {
	case !ls.hosting:
		reason = "房间尚未开启"
	case wantHost && (!isLoopback(r.RemoteAddr) || ls.hostID != ""):
		reason = "房主已存在或请从本机开房"
	case !wantHost && ls.hostID == "":
		reason = "房主尚未连接"
	case len(ls.peers) >= 4:
		reason = "房间已满"
	}
	if reason != "" {
		ls.mu.Unlock()
		_ = writeWS(conn, 8, append([]byte{0x03, 0xf0}, []byte(reason)...))
		return
	}

	ls.seq++
	c := &wsClient{
		id: fmt.Sprintf("p%d", ls.seq), name: clientText(q.Get("name"), "MJ", 12),
		skin: clientText(q.Get("skin"), "classic", 32), role: "client",
		conn: conn, out: make(chan wsFrame, 32), done: make(chan struct{}),
	}
	if wantHost {
		c.role = "host"
		ls.hostID = c.id
	}
	existing := make([]map[string]string, 0, len(ls.peers))
	for _, p := range ls.peers {
		existing = append(existing, memberInfo(p))
	}
	c.enqueue(wsJSON(map[string]interface{}{"t": "welcome", "id": c.id, "hostId": ls.hostID, "peers": existing}))
	joined := wsJSON(map[string]interface{}{"t": "peer_join", "peer": memberInfo(c)})
	for _, p := range ls.peers {
		p.enqueue(joined)
	}
	ls.peers[c.id] = c
	ls.mu.Unlock()

	go c.writeLoop()
	defer ls.removePeer(c)
	var message []byte
	var fragmented bool
	for {
		f, err := readWSFrame(brw.Reader)
		if err != nil {
			return
		}
		switch f.op {
		case 8:
			return
		case 9:
			c.enqueue(wsFrame{op: 10, data: f.data})
			continue
		case 10:
			continue
		case 1, 0:
			if (f.op == 0) != fragmented || len(message)+len(f.data) > maxMessage {
				return
			}
		default:
			return
		}
		message = append(message, f.data...)
		fragmented = !f.fin
		if f.fin {
			if !utf8.Valid(message) {
				return
			}
			ls.route(c, message)
			message = message[:0]
		}
	}
}

func (ls *localServer) removePeer(c *wsClient) {
	c.stop()
	ls.mu.Lock()
	defer ls.mu.Unlock()
	if ls.peers[c.id] != c {
		return
	}
	delete(ls.peers, c.id)
	if c.id == ls.hostID {
		ls.closeLanListenersLocked()
		return
	}
	left := wsJSON(map[string]string{"t": "peer_leave", "id": c.id})
	for _, p := range ls.peers {
		p.enqueue(left)
	}
}

func (ls *localServer) route(c *wsClient, data []byte) {
	var m map[string]json.RawMessage
	if err := json.Unmarshal(data, &m); err != nil || m == nil {
		return
	}
	var kind string
	_ = json.Unmarshal(m["t"], &kind)
	switch kind {
	case "start_match", "state", "hurt", "rescued", "hit_credit", "milkface":
		if c.role != "host" {
			return
		}
	case "cstate", "interact", "rescue", "melee":
		if c.role != "client" {
			return
		}
	case "fire", "meme":
	default:
		return
	}
	m["from"], _ = json.Marshal(c.id)
	msg := wsJSON(m)
	ls.mu.Lock()
	defer ls.mu.Unlock()
	if ls.peers[c.id] != c || len(msg.data) > maxMessage {
		return
	}
	if raw, directed := m["to"]; directed {
		var id string
		if json.Unmarshal(raw, &id) == nil {
			if p := ls.peers[id]; p != nil {
				p.enqueue(msg)
			}
		}
		return
	}
	for id, p := range ls.peers {
		if id != c.id {
			p.enqueue(msg)
		}
	}
}

func (ls *localServer) Close() {
	if ls == nil || ls.srv == nil {
		return
	}
	ls.mu.Lock()
	ls.closeLanListenersLocked()
	ls.mu.Unlock()
	ctx, cancel := context.WithTimeout(context.Background(), 500*time.Millisecond)
	defer cancel()
	_ = ls.srv.Shutdown(ctx)
}
