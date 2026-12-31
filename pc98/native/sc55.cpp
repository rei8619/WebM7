// The SC-55 family of Nuked-SC55 (GPL 2 or later) for a web worker.
// It has the same functions as mt32.cpp.
#include <emscripten.h>
#include <cstring>
#include <filesystem>
#include <memory>
#include <string>
#include <vector>
#include "diagnostics.h"
#include "emu.h"
#include "file_hashing.h"
#include "rom_io.h"
#include "standard_romsets.h"

#define API extern "C" EMSCRIPTEN_KEEPALIVE

static const int RATE = 44100;
static std::vector<uint8_t> room;
static HashedFileRegistry files;
static std::unique_ptr<Emulator> emu;
static int16_t out[8192 * 2];
static int produced, wanted;
static uint32_t rate = 33103;
static double phase;            // place of the next output sample between the last two
static float last[2], now[2];

static void onSample(void *, const AudioFrame<int32_t> &frame) {
	AudioFrame<float> f;
	Normalize(frame, f);
	last[0] = now[0]; last[1] = now[1];
	now[0] = f.left; now[1] = f.right;
	const double step = (double)rate / RATE;
	for (; phase < 1; phase += step) {
		if (produced >= 8192) continue;
		for (int c = 0; c < 2; c++) {
			float v = (last[c] + (now[c] - last[c]) * (float)phase) * 32768.f;
			out[produced * 2 + c] = (int16_t)(v > 32767 ? 32767 : v < -32768 ? -32768 : v);
		}
		produced++;
	}
	phase -= 1;
}

API uint8_t *synth_room(int size) {
	room.assign(size, 0);
	return room.data();
}
static std::string put(const std::string &path) {
	FILE *f = fopen(path.c_str(), "wb");
	if (!f) return "";
	fwrite(room.data(), 1, room.size(), f);
	fclose(f);
	return path;
}
// ROMs that are not in the table of known ones go by their names and sizes,
// as the original Nuked-SC55 takes them.
struct Named { Romset set; const char *name; RomLocation at; size_t size; std::string path; };
static Named named[] = {
	{Romset::MK1, "sc55_rom1.bin", RomLocation::ROM1, 0x8000, ""},
	{Romset::MK1, "sc55_rom2.bin", RomLocation::ROM2, 0x40000, ""},
	{Romset::MK1, "sc55_waverom1.bin", RomLocation::WAVEROM1, 0x100000, ""},
	{Romset::MK1, "sc55_waverom2.bin", RomLocation::WAVEROM2, 0x100000, ""},
	{Romset::MK1, "sc55_waverom3.bin", RomLocation::WAVEROM3, 0x100000, ""},
	{Romset::MK2, "rom1.bin", RomLocation::ROM1, 0x8000, ""},
	{Romset::MK2, "rom2.bin", RomLocation::ROM2, 0x80000, ""},
	{Romset::MK2, "rom_sm.bin", RomLocation::SMROM, 0x1000, ""},
	{Romset::MK2, "waverom1.bin", RomLocation::WAVEROM1, 0x200000, ""},
	{Romset::MK2, "waverom2.bin", RomLocation::WAVEROM2, 0x100000, ""},
};
// name: of the file, in small letters
API const char *synth_identify(const char *name) {
	static std::string text;
	SHA256_Digest digest;
	text.clear();
	if (room.empty() || room.size() > ROM_MAX_SIZE || !SHA256_HashBytes(room, digest)) return "";
	std::string path;
	for (const RomsetDefinition &def : GetStandardRomsetDefinitions()) {
		for (RomLocation at : def.GetValidLocations()) {
			if (def.romset == Romset::JV880 || def.GetHash(at) != digest) continue;
			if (path.empty()) {
				char file[32];
				snprintf(file, sizeof file, "/%02x%02x%02x%02x", digest[0], digest[1], digest[2], digest[3]);
				path = put(file);
				files.AddFile(digest, HashedFile{.path = path, .data = {}});
			}
			if (text.empty()) text = std::string(RomsetName(def.romset)) + " " + ToCString(at);
		}
	}
	for (Named &n : named) {
		if (n.size != room.size() || strcmp(n.name, name)) continue;
		n.path = put(std::string("/") + name);
		if (text.empty()) text = std::string(RomsetName(n.set)) + " " + ToCString(n.at) + " ?";
	}
	return text.c_str();
}

static void start(Romset romset, const RomsetInfo &info) {
	Diag_SetCallback(nullptr);
	emu = std::make_unique<Emulator>();
	emu->Init(EMU_Options{});
	emu->LoadRoms(romset, info);
	emu->Reset();
	emu->GetPCM().enable_oversampling = false;
	emu->SetSampleCallback(onSample, nullptr);
	rate = PCM_GetOutputFrequency(emu->GetPCM());
}
static bool complete(const RomsetDefinition &def) {
	for (RomLocation at : def.GetValidLocations())
		if (!files.Contains(def.GetHash(at)) && !IsOptionalRom(def.romset, at)) return false;
	return true;
}
static bool isMk1(Romset r) { return r == Romset::MK1 || r == Romset::CM300 || r == Romset::SCB55 || r == Romset::SC155; }
// kind: 0 any, 1 only the first SC-55 and its relatives, 2 only the mkII ones
API const char *synth_open(int kind) {
	static std::string text;
	auto wanted = [&](Romset r) { return !kind || (kind == 1) == isMk1(r); };
	for (const RomsetDefinition &def : GetStandardRomsetDefinitions()) {
		if (def.romset == Romset::JV880 || !wanted(def.romset) || !complete(def)) continue;     // JV-880: not a GS module
		RomsetInfo info;
		for (RomLocation at : def.GetValidLocations())
			if (const HashedFile *f = files.GetFile(def.GetHash(at))) info.rom_paths[(size_t)at] = f->path;
		if (!LoadRomset(info, nullptr)) continue;
		start(def.romset, info);
		text = std::string(RomsetName(def.romset)) + " (" + def.name + ")";
		return text.c_str();
	}
	for (Romset set : {Romset::MK2, Romset::MK1}) {
		if (!wanted(set)) continue;
		RomsetInfo info;
		bool all = true;
		for (Named &n : named) {
			if (n.set != set) continue;
			if (n.path.empty()) all = false;
			info.rom_paths[(size_t)n.at] = n.path;
		}
		if (!all || !LoadRomset(info, nullptr)) continue;
		start(set, info);
		text = RomsetName(set);
		return text.c_str();
	}
	return "";
}
// For measuring without ROMs: both processors run in a small loop.
API void synth_open_blank() {
	RomsetInfo info;
	auto &rom1 = info.rom_data[(size_t)RomLocation::ROM1], &sm = info.rom_data[(size_t)RomLocation::SMROM];
	rom1.assign(ROM1_SIZE, 0);
	rom1[2] = 0x01;                                  // start at 0x100
	rom1[0x104] = 0x20; rom1[0x105] = 0xFA;          // NOPs, BRA back to them
	info.rom_data[(size_t)RomLocation::ROM2].assign(ROM2_SIZE, 0);
	sm.assign(SMROM_SIZE, 0xEA);
	sm[0x10] = 0x4C; sm[0x11] = 0x00; sm[0x12] = 0xF0;
	for (int v = 0xFE0; v < 0x1000; v += 2) { sm[v] = 0x00; sm[v + 1] = 0xF0; }
	start(Romset::MK2, info);
	emu->GetPCM().config.reg_slots = 28;
	emu->GetPCM().voice_mask = emu->GetPCM().voice_mask_pending = 0xfffffff;
}
// Without sound for a second it rests until the next byte: the emulation costs
// the same for silence.
static int quiet;
static float lowIn[2], lowOut[2];
API void synth_midi(int byte) { quiet = 0; if (emu) emu->PostMIDI((uint8_t)byte); }
API int16_t *synth_out() { return out; }
API int synth_quiet() { return quiet >= RATE; }
API void synth_render(int count) {
	if (!emu || quiet >= RATE) { memset(out, 0, count * 4); return; }
	// what the last step made beyond the count comes first
	static int16_t rest[64 * 2];
	static int rests = 0;
	produced = rests;
	memcpy(out, rest, rests * 4);
	while (produced < count) emu->Step();
	rests = produced - count;
	if (rests > 64) rests = 64;
	memcpy(rest, out + count * 2, rests * 4);
	// its zero is not zero: a high pass at 5 Hz
	bool sound = false;
	for (int i = 0; i < count * 2; i++) {
		const int c = i & 1;
		const float in = out[i];
		float v = lowOut[c] = in - lowIn[c] + 0.99929f * lowOut[c];
		lowIn[c] = in;
		if (v > 32767) v = 32767; else if (v < -32768) v = -32768;
		out[i] = (int16_t)v;
		if (v > 4 || v < -4) sound = true;
	}
	quiet = sound ? 0 : quiet + count;
}
API void synth_reset() { quiet = 0; if (emu) emu->PostSystemReset(EMU_SystemReset::GS_RESET); }
