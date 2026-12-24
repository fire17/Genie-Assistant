// A regular PIE installed by Android with the rest of the signed native code.
// CPython's own byte-oriented main handles startup and shutdown.
extern int Py_BytesMain(int argc, char **argv);
int main(int argc, char **argv) { return Py_BytesMain(argc, argv); }
