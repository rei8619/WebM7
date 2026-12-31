// Makes a state small away from the page's own thread, so that the game and its sound go on.
postMessage('ready');
onmessage = async ({ data: { id, bytes } }) => {
    try {
        const s = new Blob([bytes]).stream().pipeThrough(new CompressionStream('gzip'));
        const gzip = new Uint8Array(await new Response(s).arrayBuffer());
        postMessage({ id, gzip }, [gzip.buffer]);
    } catch (e) { postMessage({ id, error: String((e && e.message) || e) }); }
};
