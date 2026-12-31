// The MT-32 / CM-32L of Munt (mt32emu, LGPL 2.1 or later) for a web worker.
// It has the same functions as sc55.cpp.
#include <emscripten.h>
#include <cstdlib>
#include <cstring>
#include <vector>
#include "mt32emu.h"

using namespace MT32Emu;
#define API extern "C" EMSCRIPTEN_KEEPALIVE

struct Rom { std::vector<Bit8u> data; ArrayFile *file; const ROMInfo *info; };
static std::vector<Rom *> roms;
static Synth *synth;
static SampleRateConverter *converter;
static DefaultMidiStreamParser *parser;
static const ROMImage *control, *pcm;
static Bit16s out[8192 * 2];
static std::vector<const ROMInfo *> all;

static const int RATE = 44100;

API unsigned char *synth_room(int size) {
	Rom *r = new Rom();
	r->data.resize(size);
	roms.push_back(r);
	return r->data.data();
}
// What the file put into the last synth_room() is: a description, or "".
API const char *synth_identify(const char *) {
	Rom *r = roms.back();
	r->file = new ArrayFile(r->data.data(), r->data.size());
	r->info = ROMInfo::getROMInfo(r->file, ROMInfo::getAllROMInfos());
	if (r->info) return r->info->description;
	delete r->file;
	delete r;
	roms.pop_back();
	return "";
}

// Every image that the files give, whole or put together from halves.
static void images(std::vector<const ROMImage *> &list) {
	for (Rom *a : roms) {
		const ROMInfo *only[2] = {a->info, NULL};
		if (a->info->pairType == ROMInfo::Full) { list.push_back(ROMImage::makeROMImage(a->file, only)); continue; }
		for (Rom *b : roms) {
			if (a->info->pairROMInfo != b->info) continue;
			if (a->info->pairType != ROMInfo::FirstHalf && a->info->pairType != ROMInfo::Mux0) continue;
			const ROMImage *m = ROMImage::makeROMImage(a->file, b->file);
			if (m && m->getROMInfo()) list.push_back(m);
		}
	}
}
// What the user chose. 0: reverb in percent, 1: DAC input mode, 2: analog output mode, 3: left and right changed over
static int option[4] = {100, 0, 2, 0};
static void apply() {
	synth->setReverbOutputGain(option[0] / 100.f);
	synth->setDACInputMode((DACInputMode)option[1]);
	synth->setReversedStereoEnabled(option[3] != 0);
}
static bool openWith(const ROMImage *c, const ROMImage *p) {
	synth = new Synth();
	if (synth->open(*c, *p, (AnalogOutputMode)option[2])) {
		apply();
		synth->setMIDIDelayMode(MIDIDelayMode_IMMEDIATE);
		converter = new SampleRateConverter(*synth, RATE, SamplerateConversionQuality_FAST);
		parser = new DefaultMidiStreamParser(*synth, 32768);
		return true;
	}
	delete synth;
	synth = NULL;
	return false;
}
// kind: 0 any, 1 only MT-32, 2 only CM-32L / LAPC-I. Returns the name of the control ROM, or "".
API const char *synth_open(int kind) {
	std::vector<const ROMImage *> list;
	images(list);
	for (int pass = 0; pass < 2; pass++) {
		for (const ROMImage *c : list) {
			if (c->getROMInfo()->type != ROMInfo::Control) continue;
			const bool cm = strstr(c->getROMInfo()->shortName, "cm32") != NULL;
			if (pass == 0 ? cm != (kind != 1) : kind != 0) continue;
			for (const ROMImage *p : list) {
				if (p->getROMInfo()->type != ROMInfo::PCM) continue;
				if (openWith(c, p)) { control = c; pcm = p; return c->getROMInfo()->description; }
			}
		}
	}
	return "";
}
API void synth_midi(int byte) {
	const Bit8u b = (Bit8u)byte;
	if (parser) parser->parseStream(&b, 1);
}
API Bit16s *synth_out() { return out; }
API int synth_quiet() { return !synth || !synth->isActive(); }
API void synth_render(int count) {
	if (converter) converter->getOutputSamples(out, count);
	else memset(out, 0, count * 4);
}
// Power off and on.
API void synth_reset() {
	if (!synth) return;
	delete parser;
	delete converter;
	synth->close();
	delete synth;
	openWith(control, pcm);
}

API void synth_option(int which, int value) {
	if (which < 0 || which > 3 || option[which] == value) return;
	option[which] = value;
	if (!synth) return;
	if (which == 2) synth_reset();
	else apply();
}

#ifdef W98_FAKE_ROMS
// For the tests: the ROMs of Munt's own tests, which have no sounds in them.
#include "test/FakeROMs.h"
API int synth_open_fake() { Test::createROMSet("cm32l_1_02", control, pcm); return openWith(control, pcm); }
#endif
